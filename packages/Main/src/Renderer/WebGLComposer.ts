import * as THREE from 'three';
import { Extent } from '@itowns/geographic';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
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

function createScratchTarget(width: number, height: number) {
    return new THREE.WebGLRenderTarget(width, height, { depthBuffer: false });
}

// The composite must not depend on the view background (set by
// the sky): areas without imagery show the tile base color.
function clearTransparent(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget) {
    renderer.setRenderTarget(target);
    renderer.getClearColor(viewClearColor);
    const viewClearAlpha = renderer.getClearAlpha();
    renderer.setClearColor(TRANSPARENT_CLEAR_COLOR, 0);
    renderer.clear();
    renderer.setClearColor(viewClearColor, viewClearAlpha);
}

// Projects a single raster on the output extent into the bound render target.
class GeographicProjectionPass {
    tile: RasterTile | null = null;
    /** Extent of the tile being composed, independent of the buffer written. */
    outputExtent: Extent | null | undefined = null;
    opacity = 1;
    _fsQuad = new FullScreenQuad();

    render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget) {
        const tile = this.tile;
        if (!tile) {
            return;
        }
        const material = getGeographicTransformMaterial(tile.layer.crs, this.outputExtent);
        if (!material) {
            return;
        }

        renderer.setRenderTarget(writeBuffer);
        material.setOutputExtent(this.outputExtent);
        material.setOpacity(this.opacity);
        this._fsQuad.material = material;

        tile.textures.forEach((texture) => {
            if (texture) {
                material.setTexture(texture);
                this._fsQuad.render(renderer);
            }
        });
    }
}

const geographicProjectionPass = new GeographicProjectionPass();

const TILE_TARGET_SIZE = 256;

// Raster of a color layer with a custom pass: its projection, then the output of its pass.
const layerSourceTarget = createScratchTarget(TILE_TARGET_SIZE, TILE_TARGET_SIZE);
const layerPassTarget = createScratchTarget(TILE_TARGET_SIZE, TILE_TARGET_SIZE);
// Accumulation of the layers of a tile when the tile pass is applied.
const composedTarget = createScratchTarget(TILE_TARGET_SIZE, TILE_TARGET_SIZE);

// Raster tile standing for the output of a custom pass, on the output extent.
const rasterTileFinalLayer = Object.assign(new THREE.EventDispatcher(), { crs: '', opacity: 1 });
const rasterTileFinal = new RasterTile(rasterTileFinalLayer as never, []);
rasterTileFinal.textures = [layerPassTarget.texture];
layerPassTarget.texture.premultiplyAlpha = true;

// Projects the raster of a color layer into the destination, blended with its opacity.
// An enabled custom pass is applied at the end: the raster is projected into a
// scratch target, the pass renders it into another, then that is blended into the destination.
function projectLayer(
    renderer: THREE.WebGLRenderer,
    raster: RasterTile,
    destination: THREE.WebGLRenderTarget,
    customPass?: Pass | null,
) {
    geographicProjectionPass.tile = raster;

    if (!customPass?.enabled) {
        geographicProjectionPass.opacity = raster.opacity;
        geographicProjectionPass.render(renderer, destination);
        return;
    }

    clearTransparent(renderer, layerSourceTarget);
    geographicProjectionPass.opacity = 1;
    geographicProjectionPass.render(renderer, layerSourceTarget);

    customPass.render(renderer, layerPassTarget, layerSourceTarget, 0, false);

    rasterTileFinalLayer.opacity = raster.opacity;
    projectLayer(renderer, rasterTileFinal, destination, null);
}

/**
 * Composes the color textures of a tile into its render target, then applies
 * the tile pass when enabled. Rasters are drawn in layer order: a raster whose
 * layer has an enabled custom pass is transformed before being blended.
 *
 * @param renderTarget - The render target of the tile.
 * @param tiles - The visible color rasters of the tile, in drawing order.
 * @param renderer - The renderer.
 * @param tilePass - Optional pass applied to the composed imagery of the tile.
 */
export function drawMap(
    renderTarget: THREE.WebGLRenderTarget,
    tiles: RasterTile[],
    renderer: THREE.WebGLRenderer,
    tilePass?: Pass | null,
): undefined {
    geographicProjectionPass.outputExtent = renderTarget.texture.extent;
    layerPassTarget.texture.extent = renderTarget.texture.extent;
    rasterTileFinalLayer.crs = renderTarget.texture.extent?.crs ?? '';

    const wasVREnabled = renderer.xr.enabled;
    if (wasVREnabled) { renderer.xr.enabled = false; }
    const currentRenderTarget = renderer.getRenderTarget();

    let destination = renderTarget;
    const activeTilePass = tilePass?.enabled ? tilePass : null;
    if (activeTilePass) {
        destination = composedTarget;
    }

    clearTransparent(renderer, destination);
    tiles.forEach(tile => projectLayer(renderer, tile, destination, tile.customPass));

    if (activeTilePass) {
        activeTilePass.render(renderer, renderTarget, destination, 0, false);
    }

    renderer.setRenderTarget(currentRenderTarget);
    if (wasVREnabled) { renderer.xr.enabled = true; }
}


