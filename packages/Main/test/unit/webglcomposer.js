import assert from 'assert';
import * as THREE from 'three';
import Tile from 'Core/Tile/Tile';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { spy } from 'sinon';
import { drawMap } from 'Renderer/WebGLComposer';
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
                opacity: mesh.material.uniforms?.opacity?.value,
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

    function createPass(enabled = true) {
        const pass = new Pass();
        pass.enabled = enabled;
        pass.render = spy();
        return pass;
    }

    function createRasterWithLayerPass(opacity, layerPass) {
        const raster = createRasterTiles(tileA)[0];
        raster.opacity = opacity;
        raster.customPass = layerPass;
        return raster;
    }

    it('applies the tile pass once, from the composed imagery into the tile render target', () => {
        const { renderer, writes } = createRecordingRenderer();
        const renderTarget = createTileRenderTarget(tileA);
        const tilePass = createPass();

        drawMap(renderTarget, createRasterTiles(tileA), renderer, tilePass);

        assert.ok(tilePass.render.calledOnce);
        const [, writeBuffer, readBuffer] = tilePass.render.firstCall.args;
        assert.equal(writeBuffer, renderTarget);
        assert.notEqual(readBuffer, renderTarget);
        assert.ok(writes.every(target => target !== renderTarget));
    });

    it('does not write into the previous tile render target', () => {
        const { renderer, writes } = createRecordingRenderer();
        const renderTargetA = createTileRenderTarget(tileA);
        const renderTargetB = createTileRenderTarget(tileB);
        const tilePass = createPass();

        drawMap(renderTargetA, createRasterTiles(tileA), renderer, tilePass);
        writes.length = 0;
        drawMap(renderTargetB, createRasterTiles(tileB), renderer, tilePass);

        assert.ok(!writes.includes(renderTargetA));
        assert.equal(tilePass.render.secondCall.args[1], renderTargetB);
    });

    it('draws directly into the tile render target when no pass is enabled', () => {
        const { renderer, writes } = createRecordingRenderer();
        const renderTarget = createTileRenderTarget(tileA);
        const tilePass = createPass(false);

        drawMap(renderTarget, createRasterTiles(tileA), renderer, tilePass);
        drawMap(renderTarget, createRasterTiles(tileA), renderer);

        assert.ok(tilePass.render.notCalled);
        assert.ok(writes.every(target => target === renderTarget));
    });

    it('applies a raster pass only to that raster, then blends it with the raster opacity', () => {
        const { renderer, draws } = createRecordingRenderer();
        const renderTarget = createTileRenderTarget(tileA);
        const layerPass = createPass();
        const layeredRaster = createRasterWithLayerPass(0.5, layerPass);
        const plainRaster = createRasterTiles(tileA)[0];

        drawMap(renderTarget, [layeredRaster, plainRaster], renderer);

        assert.ok(layerPass.render.calledOnce);
        assert.deepEqual(draws.filter(d => d.opacity === 0.5).length, 1);
        assert.equal(draws[draws.length - 1].target, renderTarget);
    });

    it('projects each raster once in layer order, the layer pass between its raster and the next', () => {
        const { renderer, draws } = createRecordingRenderer();
        const renderTarget = createTileRenderTarget(tileA);
        const layerPass = createPass();
        const calls = [];
        layerPass.render = () => calls.push(`pass@${draws.length}`);
        const first = createRasterTiles(tileA)[0];
        const second = createRasterWithLayerPass(1, layerPass);
        const third = createRasterTiles(tileA)[0];

        drawMap(renderTarget, [first, second, third], renderer);

        // first (1 draw), second projection (1 draw) then its pass and its blend, third (1 draw)
        assert.deepEqual(calls, ['pass@2']);
        assert.equal(draws.length, 4);
        assert.equal(draws[0].target, renderTarget);
        assert.notEqual(draws[1].target, renderTarget);
        assert.equal(draws[2].target, renderTarget);
        assert.equal(draws[3].target, renderTarget);
    });

    it('draws all the textures of a raster in a single projection with its output extent', () => {
        const { renderer, draws } = createRecordingRenderer();
        const renderTarget = createTileRenderTarget(tileA);
        const raster = createRasterTiles(tileA)[0];
        const second = new THREE.Texture();
        second.extent = tileA;
        raster.textures.push(second);

        drawMap(renderTarget, [raster], renderer);

        assert.equal(draws.length, 2);
        assert.ok(draws.every(d => d.material === materialUnit));
        assert.equal(materialUnit.uniforms.opacity.value, 1);
    });

    it('applies the tile pass after the layer passes', () => {
        const { renderer } = createRecordingRenderer();
        const renderTarget = createTileRenderTarget(tileA);
        const order = [];
        const layerPass = createPass();
        const tilePass = createPass();
        layerPass.render = () => order.push('layer');
        tilePass.render = () => order.push('tile');

        drawMap(renderTarget, [createRasterWithLayerPass(1, layerPass)], renderer, tilePass);

        assert.deepEqual(order, ['layer', 'tile']);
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
