import * as THREE from 'three';
import { Extent } from '@itowns/geographic';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SavePass } from 'three/examples/jsm/postprocessing/SavePass.js';
import { DotScreenPass } from 'three/examples/jsm/postprocessing/DotScreenPass.js';
import { RasterTile } from './RasterTile';
import {
    materialUnit,
    materialMercatorToWGS84,
    materialMercatorToWGS84Optimized } from './GeographicTransformMaterials';

declare module 'three' {
    interface Texture {
        extent: Extent | null | undefined;
    }
}

const getGeographicTransformMaterial =
    (input: string, outputExtent: Extent | null | undefined) => {
        if (!outputExtent || input == outputExtent.crs) {
            return materialUnit;
        }
        if (input == 'EPSG:3857' && outputExtent.crs == 'EPSG:4326') {
            // todo could computed with the size texture
            if (outputExtent.planarDimensions().x < 0.01) {
                return materialMercatorToWGS84Optimized;
            } else {
                return materialMercatorToWGS84;
            }
        }

        // eslint-disable-next-line no-console
        console.log('No Geographic Transform Material');
    };

const TRANSPARENT_CLEAR_COLOR = 0x000000;
const viewClearColor = new THREE.Color();

class GeographicProjectionPass extends Pass {
    tiles: RasterTile[];
    /** Extent of the tile being composed, independent of the buffer written. */
    outputExtent: Extent | null | undefined;
    _fsQuad: FullScreenQuad;
    clear: boolean;
    constructor() {
        super();
        this._fsQuad = new FullScreenQuad();
        this.tiles = [];
        this.outputExtent = null;
        this.clear = true;
        this.needsSwap = true;
    }

    render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget) {
        renderer.setRenderTarget(writeBuffer);

        if (this.clear) {
            // The composite must not depend on the view background (set by
            // the sky): areas without imagery show the tile base color.
            renderer.getClearColor(viewClearColor);
            const viewClearAlpha = renderer.getClearAlpha();
            renderer.setClearColor(TRANSPARENT_CLEAR_COLOR, 0);
            renderer.clear();
            renderer.setClearColor(viewClearColor, viewClearAlpha);
        }

        const outputExtent = this.outputExtent;

        this.tiles.forEach((tile) => {
            const geographicTransformMaterial = getGeographicTransformMaterial(tile.layer.crs, outputExtent);
            if (!geographicTransformMaterial) {
                return;
            }

            geographicTransformMaterial.setOutputExtent(outputExtent);
            geographicTransformMaterial.setOpacity(tile.opacity);
            this._fsQuad.material = geographicTransformMaterial;

            tile.textures.forEach((texture) => {
                if (texture) {
                    geographicTransformMaterial.setTexture(texture);
                    this._fsQuad.render(renderer);
                }
            });
        });
    }

    dispose() {
        this._fsQuad.dispose();
    }
}

const geographicProjectionPass = new GeographicProjectionPass();

// Passes applied, in order, to the composited color imagery of every tile.
// Disabled: set `enabled` to true to apply the effect.
const dotScreenPass = new DotScreenPass(new THREE.Vector2(0, 0), 0.5, 0.8);
dotScreenPass.enabled = false;
export const compositionPasses: Pass[] = [dotScreenPass];

// Copies the composer result into the tile render target. Never dispose it:
// SavePass.dispose() would dispose the tile render target.
let savePass: null | SavePass = null;
let composer: null | EffectComposer = null;

function getComposer(renderer: THREE.WebGLRenderer, renderTarget: THREE.WebGLRenderTarget): EffectComposer {
    if (!savePass) {
        savePass = new SavePass(renderTarget);
    } else {
        // Set before resizing: composer.setSize also resizes savePass.renderTarget.
        savePass.renderTarget = renderTarget;
    }
    if (!composer) {
        // Own scratch buffers: the composer never references a tile render target.
        const scratch = new THREE.WebGLRenderTarget(renderTarget.width, renderTarget.height, { depthBuffer: false });
        scratch.texture.name = 'WebGLComposer.scratch';
        const newComposer = new EffectComposer(renderer, scratch);
        newComposer.renderToScreen = false;
        newComposer.setPixelRatio(1);
        [geographicProjectionPass, ...compositionPasses, savePass]
            .forEach(pass => newComposer.addPass(pass));
        composer = newComposer;
    } else {
        composer.renderer = renderer;
        if (composer.renderTarget1.width != renderTarget.width ||
            composer.renderTarget1.height != renderTarget.height) {
            composer.setSize(renderTarget.width, renderTarget.height);
        }
    }
    return composer;
}

/**
 * Composes the color textures of a tile into its render target, then applies
 * the enabled composition passes. With enabled passes, the shared composer
 * renders off-screen into its scratch buffers: only the final copy writes
 * into the tile render target.
 *
 * @param renderTarget - The render target of the tile.
 * @param tiles - The visible color rasters of the tile, in drawing order.
 * @param renderer - The renderer.
 */
export function drawMap(
    renderTarget: THREE.WebGLRenderTarget,
    tiles: RasterTile[],
    renderer: THREE.WebGLRenderer,
): undefined {
    geographicProjectionPass.tiles = tiles;
    geographicProjectionPass.outputExtent = renderTarget.texture.extent;

    const wasVREnabled = renderer.xr.enabled;
    if (wasVREnabled) { renderer.xr.enabled = false; }

    if (compositionPasses.some(pass => pass.enabled)) {
        const sharedComposer = getComposer(renderer, renderTarget);
        sharedComposer.writeBuffer = sharedComposer.renderTarget1;
        sharedComposer.readBuffer = sharedComposer.renderTarget2;
        sharedComposer.render();
    } else {
        const currentRenderTarget = renderer.getRenderTarget();
        geographicProjectionPass.render(renderer, renderTarget);
        renderer.setRenderTarget(currentRenderTarget);
    }

    if (wasVREnabled) { renderer.xr.enabled = true; }
}
