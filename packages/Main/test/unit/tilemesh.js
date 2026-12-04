import * as THREE from 'three';
import assert from 'assert';
import TileMesh from 'Core/TileMesh';
import PlanarLayer from 'Core/Prefab/Planar/PlanarLayer';
import Tile from 'Core/Tile/Tile';
import { globalExtentTMS } from 'Core/Tile/TileGrid';
import { prepareTileMesh } from 'Core/Prefab/TileBuilder';
import OBB from 'Renderer/OBB';
import ElevationLayer from 'Layer/ElevationLayer';
import { LayeredMaterial } from 'Renderer/LayeredMaterial';
import { RasterElevationTile } from 'Renderer/RasterTile';

// It is relatively long to create TileMesh on the go (in term of code), so we
// emulate a fake one with the necessary informations in it.
function FakeTileMesh(level, parent) {
    this.id = Math.random().toString(36);
    this.level = level;
    this.parent = parent;
}
FakeTileMesh.prototype = Object.create({});
FakeTileMesh.prototype.constructor = FakeTileMesh;
FakeTileMesh.prototype.findCommonAncestor = TileMesh.prototype.findCommonAncestor;

describe('TileMesh', function () {
    const tile = new Tile('EPSG:3857', 5, 10, 10);
    const geom = new THREE.BufferGeometry();
    geom.OBB = new OBB();

    const tree = [
        [new FakeTileMesh(0)],
    ];

    // root + three levels
    for (let i = 1; i < 4; i++) {
        tree[i] = [];
        // four child per parent
        for (let j = 0; j < 4 ** i; j++) {
            const tile = new FakeTileMesh(i, tree[i - 1][~~(j / 4)]);
            tree[i].push(tile);
        }
    }

    const globalExtent = globalExtentTMS.get('EPSG:3857');
    // const view = new PlanarView(viewerDiv, globalExtent, { maxSubdivisionLevel: 20 });

    const planarlayer = new PlanarLayer('globe', globalExtent, new THREE.Group());

    // Mock scheduler
    const context = {
        view: {
            notifyChange: () => true,
        },
        scheduler: {
            commands: [],
            execute: (cmd) => {
                context.scheduler.commands.push(cmd);
                return new Promise(() => { /* no-op */ });
            },
        },
    };

    it('should find the correct common ancestor between two tiles of same level', function () {
        const res = tree[2][0].findCommonAncestor(tree[2][1]);
        assert.equal(res, tree[1][0]);
    });

    it('subdivide tile by 4 tiles', (done) => {
        const tile = planarlayer.object3d.children[0];
        planarlayer.subdivideNode(context, tile).then(() => {
            assert.equal(tile.children.length, 4);
            done();
        });
    });

    it('Choose the right typed Array', function () {
        const paramsGeometry = {
            extent: planarlayer.object3d.children[0].extent,
            level: 0,
            segments: 260,
            disableSkirt: true,
        };

        const { geometry } = prepareTileMesh(planarlayer.builder, paramsGeometry);

        const position = geometry.attributes.position;
        assert.ok(position.array.constructor.name == 'Float32Array');

        const paramsGeometry2 = {
            extent: planarlayer.object3d.children[0].extent,
            level: 0,
            segments: (2 ** 16),
            disableSkirt: true,
        };

        assert.throws(() => prepareTileMesh(planarlayer.builder, paramsGeometry2), new Error('Tile segments count is too big'));
    });

    it('should find the correct common ancestor between two tiles of different level', function () {
        const res = tree[2][0].findCommonAncestor(tree[3][4]);
        assert.equal(res, tree[1][0]);
    });

    it('should find the correct common ancestor between two tiles to be the first one', function () {
        const res = tree[2][0].findCommonAncestor(tree[3][0]);
        assert.equal(res, tree[2][0]);
    });

    it('should find the correct common ancestor between two tiles to be the root', function () {
        const res = tree[3][60].findCommonAncestor(tree[2][0]);
        assert.equal(res, tree[0][0]);
    });

    it('Cache tile geometry', function () {
        const paramsGeometry = {
            extent: planarlayer.object3d.children[0].extent,
            level: 0,
            segments: 4,
            disableSkirt: true,
        };

        const { geometry } = prepareTileMesh(planarlayer.builder, paramsGeometry);
        geometry.increaseRefCount();

        const r = prepareTileMesh(planarlayer.builder, paramsGeometry);

        assert.equal(r.geometry.refCount, 1);
    });

    it('Dispose tile geometry', function () {
        const paramsGeometry = {
            extent: planarlayer.object3d.children[0].extent,
            level: 0,
            segments: 2,
            disableSkirt: true,
        };

        const { geometry } =  prepareTileMesh(planarlayer.builder, paramsGeometry);
        geometry.dispose();
        assert.equal(geometry.index, null);
    });

    it('throw error if there\'s not extent in constructor', () => {
        assert.doesNotThrow(() => {
            // eslint-disable-next-line no-unused-vars
            const tileMesh = new TileMesh(geom, new LayeredMaterial(), planarlayer, tile.toExtent('EPSG:3857'), 0);
        });
        assert.throws(() => {
            // eslint-disable-next-line no-unused-vars
            const tileMesh = new TileMesh(geom, new LayeredMaterial(), planarlayer);
        });
    });

    const elevationLayer = new ElevationLayer('elevation', { crs: 'EPSG:3857', source: { url: 'node', zoom: { min: 0, max: Infinity }, hasData: () => true } });
    elevationLayer.parent = planarlayer;

    const material = new LayeredMaterial();

    it('event rasterElevationLevelChanged RasterElevationTile sets TileMesh bounding box ', () => {
        const tileMesh = new TileMesh(geom, material, planarlayer, tile.toExtent('EPSG:3857'), 0);
        tileMesh.parent = {};
        const rasterNode = elevationLayer.addRasterTile(tileMesh);
        rasterNode.state.noMoreUpdatePossible();
        rasterNode.level = 1;
        const min = 50;
        const max = 500;
        rasterNode.min = min;
        rasterNode.max = max;
        rasterNode.dispatchEvent({ type: 'rasterElevationLevelChanged', node: rasterNode });
        assert.equal(tileMesh.obb.z.min, min);
        assert.equal(tileMesh.obb.z.max, max);

        rasterNode.min = null;
        rasterNode.max = null;
        rasterNode.dispatchEvent({ type: 'rasterElevationLevelChanged', node: rasterNode });
        assert.equal(tileMesh.obb.z.min, min);
        assert.equal(tileMesh.obb.z.max, max);
    });

    it('setBBoxZ keeps current bounds when no elevation texture is loaded', () => {
        const tileMesh = new TileMesh(geom, new LayeredMaterial(), planarlayer, tile.toExtent('EPSG:3857'), 0);
        tileMesh.obb.updateZ({ min: 5, max: 50, scale: 2 });

        tileMesh.setBBoxZ();
        assert.deepEqual([tileMesh.obb.z.min, tileMesh.obb.z.max, tileMesh.obb.z.scale], [5, 50, 2]);

        tileMesh.setBBoxZ({ scale: 3 });
        assert.deepEqual([tileMesh.obb.z.min, tileMesh.obb.z.max, tileMesh.obb.z.scale], [5, 50, 3]);
    });

    it('addRasterTile keeps inherited bounds until its texture is loaded', () => {
        const tileMesh = new TileMesh(geom, new LayeredMaterial(), planarlayer, tile.toExtent('EPSG:3857'), 0);
        tileMesh.parent = {};
        tileMesh.obb.updateZ({ min: 5, max: 50, scale: 2 });

        elevationLayer.addRasterTile(tileMesh);
        assert.deepEqual([tileMesh.obb.z.min, tileMesh.obb.z.max, tileMesh.obb.z.scale], [5, 50, 2]);
    });

    it('RasterElevationTile throws error if ElevationLayer.useRgbaTextureElevation is true', () => {
        elevationLayer.useRgbaTextureElevation = true;
        const tileMesh = new TileMesh(geom, material, planarlayer, tile.toExtent('EPSG:3857'), 0);
        tileMesh.parent = {};
        assert.throws(() => {
            elevationLayer.addRasterTile(tileMesh);
        });
    });


    it('RasterElevationTile is set if ElevationLayer.useColorTextureElevation is true', () => {
        delete elevationLayer.useRgbaTextureElevation;
        elevationLayer.useColorTextureElevation = true;
        elevationLayer.colorTextureElevationMinZ = 10;
        elevationLayer.colorTextureElevationMaxZ = 100;
        material.removeTile(elevationLayer.id);
        const tileMesh = new TileMesh(geom, material, planarlayer, tile.toExtent('EPSG:3857'), 0);
        tileMesh.parent = {};
        const rasterNode = elevationLayer.addRasterTile(tileMesh);
        assert.equal(rasterNode.min, elevationLayer.colorTextureElevationMinZ);
        assert.equal(rasterNode.max, elevationLayer.colorTextureElevationMaxZ);
    });

    it('RasterElevationTile min and max are set by xbil texture', () => {
        delete elevationLayer.useColorTextureElevation;
        const tileMesh = new TileMesh(geom, material, planarlayer, tile.toExtent('EPSG:3857'), 0);
        tileMesh.parent = {};
        material.removeTile(elevationLayer.id);
        const rasterNode = elevationLayer.addRasterTile(tileMesh);
        const texture = new THREE.Texture();
        texture.extent = new Tile('EPSG:3857', 5, 10, 10);
        texture.image = {
            width: 3,
            height: 3,
            data: [14.5, 10, 8, 2.3, 10, 14.5, 8, 2.301, 2.3],
        };
        rasterNode.setTextures([texture], [new THREE.Vector3(0, 0, 1)]);
        assert.equal(rasterNode.min, 2.3);
        assert.equal(rasterNode.max, 14.5);
    });

    it('RasterElevationTile.initFromParent computes min and max on the child crop', () => {
        const parentTile = new Tile('EPSG:3857', 4, 5, 5);
        const childTile = new Tile('EPSG:3857', 5, 10, 10);
        const size = 16;
        const data = new Float32Array(size * size).fill(100);
        const texelIndex = (u, v) => Math.floor((1 - v) * size) * size + Math.floor(u * size);
        const { x: ox, y: oy, z: sx, w: sy } = childTile.offsetToParent(parentTile);
        const childCenter = [ox + sx / 2, oy + sy / 2];
        data[texelIndex(...childCenter)] = 150;
        data[texelIndex(1 - childCenter[0], 1 - childCenter[1])] = 2000;

        const texture = new THREE.Texture();
        texture.extent = parentTile;
        texture.image = { width: size, height: size, data };
        const parentRaster = new RasterElevationTile(elevationLayer, [parentTile]);
        parentRaster.setTextures([texture]);
        assert.deepEqual([parentRaster.min, parentRaster.max], [100, 2000]);

        const childRaster = new RasterElevationTile(elevationLayer, [childTile]);
        let levelChanged = false;
        childRaster.addEventListener('rasterElevationLevelChanged', () => { levelChanged = true; });
        childRaster.initFromParent(parentRaster);

        assert.equal(childRaster.level, parentTile.zoom);
        assert.deepEqual([childRaster.min, childRaster.max], [100, 150]);
        assert.ok(levelChanged);
    });
});
