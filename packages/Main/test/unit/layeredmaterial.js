import assert from 'assert';
import ColorLayer from 'Layer/ColorLayer';
import TMSSource from 'Source/TMSSource';
import GlobeView from 'Core/Prefab/GlobeView';
import { Coordinates } from '@itowns/geographic';
import TileMesh from 'Core/TileMesh';
import * as THREE from 'three';
import Tile from 'Core/Tile/Tile';
import OBB from 'Renderer/OBB';
import { LayeredMaterial } from 'Renderer/LayeredMaterial';
import * as sinon from 'sinon';
import Fetcher from 'Provider/Fetcher';
import Source from 'Source/Source';
import { RasterTile } from 'Renderer/RasterTile';
import { RenderTargetCache } from 'Renderer/RenderTargetCache';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import Renderer from './bootstrap';

describe('RasterTile inheritance from parent', function () {
    const crs = 'EPSG:4326';
    const parentTile = new Tile(crs, 4, 1, 1);
    const childTile = new Tile(crs, 5, 2, 3);
    let layer;
    let parentRaster;
    let parentTexture;

    beforeEach(function () {
        const source = new Source({ url: 'http://', crs });
        layer = new ColorLayer('inherit', { source, crs });
        parentTexture = new THREE.Texture();
        parentTexture.extent = parentTile;
        parentRaster = new RasterTile(layer, [parentTile]);
        parentRaster.setTextures([parentTexture]);
    });

    it('initializes a child raster with the parent texture cropped to the child extent', () => {
        const childRaster = new RasterTile(layer, [childTile]);
        childRaster.initFromParent(parentRaster);

        assert.equal(childRaster.textures[0], parentTexture);
        assert.equal(childRaster.level, parentTile.zoom);
        assert.deepEqual(childRaster.mapTransforms[0].elements,
            childTile.transformToParent(parentTile).elements);
        assert.equal(childRaster.state.hasFinished(), false);
    });

    it('stops updating when the inherited level is the last level to fetch', () => {
        layer.source.zoom.max = parentTile.zoom;
        const childRaster = new RasterTile(layer, [childTile]);
        childRaster.initFromParent(parentRaster);

        assert.equal(childRaster.state.hasFinished(), true);
    });

    it('ignores a missing parent raster', () => {
        const childRaster = new RasterTile(layer, [childTile]);
        childRaster.initFromParent(undefined);

        assert.equal(childRaster.textures.length, 0);
        assert.equal(childRaster.hasData(), false);
    });
});

describe('RasterLayer update of tiles not rendered', function () {
    const crs = 'EPSG:4326';
    let layer;
    let node;
    let load;

    beforeEach(function () {
        layer = new ColorLayer('notRendered', { source: new Source({ url: 'http://', crs }), crs });
        const raster = new RasterTile(layer, [new Tile(crs, 5, 2, 3)]);
        load = sinon.stub(raster, 'load').resolves();
        const material = new LayeredMaterial();
        material.addRasterTile(raster);
        node = { visible: true, pendingSubdivision: false, material };
    });

    it('loads the raster of a rendered tile', () => {
        layer.update({}, layer, node);
        assert.equal(load.callCount, 1);
    });

    it('does not load the raster of a hidden tile', () => {
        node.material.visible = false;
        layer.update({}, layer, node);
        assert.equal(load.callCount, 0);
    });

    it('does not load the raster of a tile being subdivided', () => {
        node.pendingSubdivision = true;
        layer.update({}, layer, node);
        assert.equal(load.callCount, 0);
    });
});

describe('LayeredMaterial with inherited rasters', function () {
    // Minimal renderer accepting the composition calls as no-ops.
    const renderer = new Proxy({
        xr: { enabled: false },
        getPixelRatio: () => 1,
        getSize: target => target.set(256, 256),
    }, { get: (target, key) => (key in target ? target[key] : () => {}) });
    const crs = 'EPSG:4326';
    const parentTile = new Tile(crs, 4, 1, 1);
    const childTile = new Tile(crs, 5, 2, 3);
    const childExtent = childTile.toExtent(crs);
    let layer;
    let childMaterial;
    let renderTargetCache;

    beforeEach(function () {
        const source = new Source({ url: 'http://', crs });
        layer = new ColorLayer('inherit', { source, crs });
        renderTargetCache = new RenderTargetCache();

        const parentTexture = new THREE.Texture();
        parentTexture.extent = parentTile;
        const parentRaster = new RasterTile(layer, [parentTile]);
        parentRaster.setTextures([parentTexture]);

        const childRaster = new RasterTile(layer, [childTile]);
        childRaster.initFromParent(parentRaster);
        childMaterial = new LayeredMaterial();
        childMaterial.renderTargetCache = renderTargetCache;
        childMaterial.addRasterTile(childRaster);
        childMaterial.setColorTileIds([layer.id]);
    });

    it('composes its own map from inherited color rasters', () => {
        childMaterial.updateLayersUniforms(renderer, childExtent);

        const renderTarget = renderTargetCache.get(childExtent.toString());
        assert.ok(renderTarget);
        assert.equal(childMaterial.uniforms.map.value, renderTarget.texture);
    });

    it('composes its map when another visible color raster has no data on the tile', () => {
        const fileLayer = new ColorLayer('file', { source: new Source({ url: 'http://', crs }), crs });
        const emptyRaster = new RasterTile(fileLayer, [childTile]);
        emptyRaster.state.noMoreUpdatePossible();
        childMaterial.addRasterTile(emptyRaster);
        childMaterial.setColorTileIds([layer.id, fileLayer.id]);

        childMaterial.updateLayersUniforms(renderer, childExtent);

        const renderTarget = renderTargetCache.get(childExtent.toString());
        assert.ok(renderTarget);
        assert.equal(childMaterial.uniforms.map.value, renderTarget.texture);
    });

    it('redraws its map when no visible color raster is left to compose', () => {
        layer.visible = false;

        childMaterial.updateLayersUniforms(renderer, childExtent);

        const renderTarget = renderTargetCache.get(childExtent.toString());
        assert.ok(renderTarget);
        assert.equal(childMaterial.uniforms.map.value, renderTarget.texture);
    });

    it('applies the custom pass of its layer once to the composed map', () => {
        const customPass = new Pass();
        customPass.render = sinon.spy();
        childMaterial.customPass = customPass;

        childMaterial.updateLayersUniforms(renderer, childExtent);
        assert.equal(customPass.render.callCount, 1);

        customPass.enabled = false;
        childMaterial.updateLayersUniforms(renderer, childExtent);
        assert.equal(customPass.render.callCount, 1);
    });

    it('applies the custom pass of a color layer only for that layer, keeping the layer opacity', () => {
        const otherLayer = new ColorLayer('other', { source: new Source({ url: 'http://', crs }), crs });
        const otherRaster = new RasterTile(otherLayer, [childTile]);
        const texture = new THREE.Texture();
        texture.extent = childTile;
        otherRaster.setTextures([texture]);
        childMaterial.addRasterTile(otherRaster);
        childMaterial.setColorTileIds([layer.id, otherLayer.id]);

        const layerPass = new Pass();
        layerPass.render = sinon.spy();
        layer.customPass = layerPass;
        layer.opacity = 0.5;

        childMaterial.updateLayersUniforms(renderer, childExtent);
        assert.equal(layerPass.render.callCount, 1);

        layer.customPass = null;
        childMaterial.updateLayersUniforms(renderer, childExtent);
        assert.equal(layerPass.render.callCount, 1);
    });
});

describe('TiledGeometryLayer customPass', function () {
    const renderer = new Renderer();
    const p = { coord: new Coordinates('EPSG:4326', -75.6114, 40.03428, 0), heading: 180, range: 4000, tilt: 22 };
    const view = new GlobeView(renderer.domElement, p, { renderer, noControls: true });

    it('is null by default', () => {
        assert.equal(view.tileLayer.customPass, null);
    });

    it('is forwarded to the tiles from the layer configuration', async () => {
        const customPass = new Pass();
        const passView = new GlobeView(renderer.domElement, p, { renderer, noControls: true, customPass });

        await Promise.all(passView.tileLayer._promises);

        assert.equal(passView.tileLayer.customPass, customPass);
        assert.equal(passView.tileLayer.level0Nodes[0].material.customPass, customPass);
    });
});

describe('material state vs layer state', function () {
    const renderer = new Renderer();
    const p = { coord: new Coordinates('EPSG:4326', -75.6114, 40.03428, 0), heading: 180, range: 4000, tilt: 22 };
    const view = new GlobeView(renderer.domElement, p, { renderer, noControls: true });

    let layer;
    let material;
    let node;
    let context;
    let stubFetcherTexture;

    before(function () {
        stubFetcherTexture = sinon.stub(Fetcher, 'texture')
            .callsFake(() => Promise.resolve(null));
        const source = new TMSSource({ crs: 'EPSG:4326', url: 'http://tms.test' });
        layer = new ColorLayer('color', {
            source,
            crs: 'EPSG:4326',
        });
        view.tileLayer.colorLayersOrder = [layer.id];
        view.addLayer(layer);

        const extent = new Tile('EPSG:4326', 3, 0, 0).toExtent('EPSG:4326');
        material = new LayeredMaterial();
        const geom = new THREE.BufferGeometry();
        geom.OBB = new OBB(new THREE.Vector3(), new THREE.Vector3(1, 1, 1));
        node = new TileMesh(geom, material, view.tileLayer, extent);
        node.parent = {};

        context = { view, scheduler: view.mainLoop.scheduler };
    });

    after(function () {
        stubFetcherTexture.restore();
    });

    it('should correctly initialize opacity & visibility', () => {
        layer.update(context, layer, node, node.parent);
        const nodeLayer = material.getTile(layer.id);
        nodeLayer.textures.push(new THREE.Texture());
        assert.equal(nodeLayer.opacity, layer.opacity);
        assert.equal(nodeLayer.visible, layer.visible);
    });

    it('should update material opacity & visibility', () => {
        layer.opacity = 0.5;
        layer.visible = false;
        const nodeLayer = material.getTile(layer.id);
        assert.equal(nodeLayer.opacity, layer.opacity);
        assert.equal(nodeLayer.visible, layer.visible);
    });

    it('should update material uniforms', () => {
        const renderTargetCache = view.tileLayer.renderTargetCache;
        node.material.renderTargetCache = renderTargetCache;

        layer.visible = false;
        node.material.layersNeedUpdate = true;
        node.onBeforeRender(renderer);
        const renderTarget = renderTargetCache.get(node.extent.toString());
        assert.ok(renderTarget);
        assert.equal(material.uniforms.map.value, renderTarget.texture);
        assert.equal(material.layersNeedUpdate, false);

        layer.visible = true;
        material.getTile(layer.id).textures[0].extent = new Tile('EPSG:4326', 3, 0, 0);
        node.material.layersNeedUpdate = true;
        node.onBeforeRender(renderer);
        assert.equal(material.uniforms.map.value, renderTarget.texture);
        assert.equal(material.layersNeedUpdate, false);
    });
});
