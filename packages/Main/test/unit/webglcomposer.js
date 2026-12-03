import assert from 'assert';
import * as THREE from 'three';
import Tile from 'Core/Tile/Tile';
import { drawMap, compositionPasses } from 'Renderer/WebGLComposer';
import {
    materialUnit,
    materialMercatorToWGS84,
} from 'Renderer/GeographicTransformMaterials';

const VIEW_CLEAR_COLOR = 0x030508;

// Records the render target bound at each draw call, the material drawn and
// the clear state used at each clear.
function createRecordingRenderer() {
    let current = null;
    const writes = [];
    const draws = [];
    const clears = [];
    const clearColor = new THREE.Color(VIEW_CLEAR_COLOR);
    let clearAlpha = 1;
    const renderer = new Proxy({
        xr: { enabled: false },
        getPixelRatio: () => 1,
        getSize: target => target.set(256, 256),
        getRenderTarget: () => current,
        setRenderTarget: (target) => { current = target; },
        render: (mesh) => {
            writes.push(current);
            draws.push({
                target: current,
                material: mesh.material,
                premultipliedTexture: mesh.material.uniforms?.premultipliedTexture?.value,
            });
        },
        getClearColor: target => target.copy(clearColor),
        setClearColor: (color, alpha) => {
            clearColor.set(color);
            if (alpha !== undefined) { clearAlpha = alpha; }
        },
        getClearAlpha: () => clearAlpha,
        setClearAlpha: (alpha) => { clearAlpha = alpha; },
        clear: () => {
            clears.push({ target: current, color: clearColor.getHex(), alpha: clearAlpha });
        },
    }, { get: (target, key) => (key in target ? target[key] : () => {}) });
    return { renderer, writes, draws, clears, clearColor, getClearAlpha: () => clearAlpha };
}

function createTileRenderTarget(tile) {
    const renderTarget = new THREE.WebGLRenderTarget(256, 256, { depthBuffer: false });
    renderTarget.texture.extent = tile.toExtent('EPSG:4326');
    return renderTarget;
}

function createRasterTiles(tile) {
    const texture = new THREE.Texture();
    texture.extent = tile;
    return [{ layer: { crs: 'EPSG:4326' }, visible: true, opacity: 1, textures: [texture] }];
}

describe('drawMap with composition passes', function () {
    const tileA = new Tile('EPSG:4326', 3, 1, 1);
    const tileB = new Tile('EPSG:4326', 3, 1, 2);

    function setPassesEnabled(enabled) {
        compositionPasses.forEach((pass) => { pass.enabled = enabled; });
    }

    afterEach(() => setPassesEnabled(false));

    it('never draws an effect on the screen and ends in the tile render target', () => {
        setPassesEnabled(true);
        const { renderer, writes } = createRecordingRenderer();
        const renderTarget = createTileRenderTarget(tileA);

        drawMap(renderTarget, createRasterTiles(tileA), renderer);

        assert.ok(writes.length > 1);
        assert.ok(writes.every(target => target !== null));
        assert.equal(writes[writes.length - 1], renderTarget);
    });

    it('does not write into the previous tile render target', () => {
        setPassesEnabled(true);
        const { renderer, writes } = createRecordingRenderer();
        const renderTargetA = createTileRenderTarget(tileA);
        const renderTargetB = createTileRenderTarget(tileB);

        drawMap(renderTargetA, createRasterTiles(tileA), renderer);
        writes.length = 0;
        drawMap(renderTargetB, createRasterTiles(tileB), renderer);

        assert.ok(!writes.includes(renderTargetA));
        assert.equal(writes[writes.length - 1], renderTargetB);
    });

    it('draws directly into the tile render target when the passes are disabled', () => {
        const { renderer, writes } = createRecordingRenderer();
        const renderTarget = createTileRenderTarget(tileA);

        drawMap(renderTarget, createRasterTiles(tileA), renderer);

        assert.deepEqual(writes, [renderTarget]);
    });
});

describe('drawMap with color layers in different projections', function () {
    const outputTile = new Tile('EPSG:4326', 3, 1, 1);
    let renderTarget;

    function createRaster(crs, tile) {
        const texture = new THREE.Texture();
        texture.extent = tile;
        return { layer: { crs }, visible: true, opacity: 1, textures: [texture] };
    }

    const mercatorRaster = () => createRaster('EPSG:3857', new Tile('EPSG:3857', 3, 2, 4));
    const geographicRaster = () => createRaster('EPSG:4326', outputTile);

    beforeEach(function () {
        renderTarget = createTileRenderTarget(outputTile);
    });

    it('projects each raster from its own projection, Web Mercator first', () => {
        const { renderer, draws } = createRecordingRenderer();

        drawMap(renderTarget, [mercatorRaster(), geographicRaster()], renderer);

        assert.deepEqual(draws.map(d => d.material), [materialMercatorToWGS84, materialUnit]);
        assert.ok(draws.every(d => d.target === renderTarget));
    });

    it('projects each raster from its own projection, geographic first', () => {
        const { renderer, draws } = createRecordingRenderer();

        drawMap(renderTarget, [geographicRaster(), mercatorRaster()], renderer);

        assert.deepEqual(draws.map(d => d.material), [materialUnit, materialMercatorToWGS84]);
    });

    it('skips only the raster whose projection has no transform', () => {
        const { renderer, draws } = createRecordingRenderer();
        const unsupportedRaster = createRaster('EPSG:2154', outputTile);

        drawMap(renderTarget, [unsupportedRaster, geographicRaster()], renderer);

        assert.deepEqual(draws.map(d => d.material), [materialUnit]);
    });

    it('only clears the tile render target when there is no raster', () => {
        const { renderer, draws, clears } = createRecordingRenderer();

        drawMap(renderTarget, [], renderer);

        assert.equal(draws.length, 0);
        assert.equal(clears.length, 1);
        assert.equal(clears[0].target, renderTarget);
    });

    it('clears to transparent and restores the renderer clear state', () => {
        const recorder = createRecordingRenderer();

        drawMap(renderTarget, [geographicRaster()], recorder.renderer);

        assert.deepEqual(recorder.clears.map(c => [c.color, c.alpha]), [[0x000000, 0]]);
        assert.equal(recorder.clearColor.getHex(), VIEW_CLEAR_COLOR);
        assert.equal(recorder.getClearAlpha(), 1);
    });

    it('tells the projection whether each texture has premultiplied alpha', () => {
        const { renderer, draws } = createRecordingRenderer();
        const premultipliedRaster = geographicRaster();
        premultipliedRaster.textures[0].premultiplyAlpha = true;

        drawMap(renderTarget, [premultipliedRaster, mercatorRaster(), geographicRaster()], renderer);

        assert.deepEqual(draws.map(d => d.premultipliedTexture), [true, false, false]);
    });
});
