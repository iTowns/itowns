import assert from 'assert';
import * as THREE from 'three';
import { Extent, Coordinates } from '@itowns/geographic';
import PlanarView from 'Core/Prefab/PlanarView';
import { CAMERA_TYPE } from 'Renderer/Camera';
import GlobeView from 'Core/Prefab/GlobeView';
import ColorLayer from 'Layer/ColorLayer';
import ElevationLayer from 'Layer/ElevationLayer';
import TMSSource from 'Source/TMSSource';
import Renderer from './bootstrap';

describe('TiledGeometryLayer child rasters', function () {
    const renderer = new Renderer();
    const placement = { coord: new Coordinates('EPSG:4326', 4.63, 43.67), range: 3919 };
    const view = new GlobeView(renderer.domElement, placement, { renderer, noControls: true });
    const tileLayer = view.tileLayer;
    let root;
    let childExtent;

    function attach(layer) {
        layer.ready = true;
        layer.parent = tileLayer;
        tileLayer.attachedLayers.push(layer);
        return layer;
    }

    function textureFor(tile, data) {
        const texture = new THREE.Texture();
        texture.extent = tile;
        if (data) {
            texture.image = { width: 2, height: 2, data };
        }
        return texture;
    }

    function updateLayer(layer, node) {
        layer.frozen = true;
        layer.update({ view }, layer, node);
    }

    before(() => tileLayer.whenReady.then(() => {
        root = tileLayer.level0Nodes[0];
        childExtent = root.extent.subdivision()[0];
    }));

    afterEach(function () {
        root.remove(...root.children.filter(c => c.isTileMesh));
        for (const layer of tileLayer.attachedLayers.slice()) {
            tileLayer.detach(layer);
            root.material.removeTile(layer.id);
        }
    });

    it('links the new tile to its parent and creates no raster', () => {
        const layer = attach(new ColorLayer('color', { crs: 'EPSG:4326', source: new TMSSource({ crs: 'EPSG:4326', url: 'http://tms.test' }) }));
        const child = tileLayer.convert(root, childExtent);
        assert.equal(child.parent, root);
        assert.equal(child.material.getTile(layer.id), undefined);
    });

    it('creates child color rasters initialized from the parent raster', () => {
        const layer = attach(new ColorLayer('color', { crs: 'EPSG:4326', source: new TMSSource({ crs: 'EPSG:4326', url: 'http://tms.test' }) }));
        tileLayer.colorLayersOrder = [layer.id];
        const parentRaster = layer.addRasterTile(root);
        const texture = textureFor(parentRaster.tiles[0]);
        parentRaster.setTextures([texture]);

        const child = tileLayer.convert(root, childExtent);
        updateLayer(layer, child);
        const childRaster = child.material.getTile(layer.id);
        assert.ok(childRaster);
        assert.equal(childRaster.textures[0], texture);
        assert.equal(childRaster.level, parentRaster.level);
    });

    it('creates child elevation rasters and sets the child bounding box', () => {
        const layer = attach(new ElevationLayer('elevation', { crs: 'EPSG:4326', source: new TMSSource({ crs: 'EPSG:4326', url: 'http://tms.test' }) }));
        const parentRaster = layer.addRasterTile(root);
        parentRaster.setTextures([textureFor(parentRaster.tiles[0], new Float32Array([120, 120, 120, 120]))]);

        const child = tileLayer.convert(root, childExtent);
        updateLayer(layer, child);
        const childRaster = child.material.getCurrentElevationTile();
        assert.ok(childRaster);
        assert.deepEqual([child.obb.z.min, child.obb.z.max], [120, 120]);
    });

    it('initializes a raster created by update() from node.parent', () => {
        const layer = attach(new ColorLayer('later', { crs: 'EPSG:4326', source: new TMSSource({ crs: 'EPSG:4326', url: 'http://tms.test' }) }));
        tileLayer.colorLayersOrder = [layer.id];
        const parentRaster = layer.addRasterTile(root);
        const texture = textureFor(parentRaster.tiles[0]);
        parentRaster.setTextures([texture]);
        const child = tileLayer.convert(root, childExtent);

        updateLayer(layer, child);
        assert.equal(child.material.getTile(layer.id).textures[0], texture);
    });

    it('does not inherit outside the source limit when noTextureParentOutsideLimit is set', () => {
        const source = new TMSSource({ crs: 'EPSG:4326', url: 'http://tms.test' });
        const layer = attach(new ColorLayer('limited', { crs: 'EPSG:4326', source }));
        layer.noTextureParentOutsideLimit = true;
        tileLayer.colorLayersOrder = [layer.id];
        const parentRaster = layer.addRasterTile(root);
        parentRaster.setTextures([textureFor(parentRaster.tiles[0])]);
        source.hasData = () => false;

        const child = tileLayer.convert(root, childExtent);
        updateLayer(layer, child);
        assert.equal(child.material.getTile(layer.id).textures.length, 0);
    });
});

describe('TiledGeometryLayer', function () {
    const renderer = new Renderer();
    const extent = new Extent(
        'EPSG:4326',
        1000000, 1500000,
        1000000, 1500000,
    );
    const viewPerspective = new PlanarView(renderer.domElement, extent, { renderer });
    const viewOrtho = new PlanarView(renderer.domElement, extent, { renderer, cameraType: CAMERA_TYPE.ORTHOGRAPHIC });

    it('subdivide should compute a screenSize', function () {
        // perspective camera
        viewPerspective.tileLayer.subdivision({ camera: viewPerspective.camera }, viewPerspective.tileLayer.level0Nodes[0]);
        assert.notEqual(viewPerspective.tileLayer.level0Nodes[0].screenSize, undefined);

        // orthographic camera
        viewOrtho.tileLayer.subdivision({ camera: viewOrtho.camera }, viewOrtho.tileLayer.level0Nodes[0]);
        assert.notEqual(viewOrtho.tileLayer.level0Nodes[0].screenSize, undefined);
    });

    it('should allow hide skirt', function () {
        // planar view
        const viewPlanar = new PlanarView(renderer.domElement, extent, { renderer, hideSkirt: true });
        assert.ok(viewPlanar);

        // globe view
        const placement = { coord: new Coordinates('EPSG:4326', 4.631512, 43.675626), range: 3919 };
        const viewGlobe = new GlobeView(renderer.domElement, placement, { renderer, hideSkirt: true });
        assert.ok(viewGlobe);
    });
});
