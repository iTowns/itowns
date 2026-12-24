import * as THREE from 'three';
import { CRS } from '@itowns/geographic';
import assert from 'assert';
import GeoJsonParser from 'Parser/GeoJsonParser';
import Feature2Mesh, { applyStyle, rebuildMeshTopology } from 'Converter/Feature2Mesh';
import Style from 'Core/Style';

import geojson from '../data/geojson/holes.geojson';
import geojson2 from '../data/geojson/simple.geojson';
import geojson3 from '../data/geojson/points.geojson';

CRS.defs('EPSG:3946',
    '+proj=lcc +lat_1=45.25 +lat_2=46.75 +lat_0=46 +lon_0=3 +x_0=1700000 +y_0=5200000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs');

function computeAreaOfMesh(mesh) {
    // Sum each triangle area
    let area = 0;
    for (let i = 0; i < mesh.geometry.index.array.length; i += 3) {
        const contour = [];
        for (let j = 0; j < 3; j++) {
            const index = mesh.geometry.index.array[i + j];
            contour.push(
                new THREE.Vector3().fromArray(
                    mesh.geometry.attributes.position.array, 3 * index));
        }
        area += THREE.ShapeUtils.area(contour);
    }
    return area;
}
function makeTree() {
    const trunkRadius = 5;
    const trunkHeight = 20;
    const topHeight = 10;
    const root = new THREE.Object3D();

    // Trunk
    const geometry = new THREE.CylinderGeometry(trunkRadius, trunkRadius, trunkHeight, 32);
    const material = new THREE.MeshPhongMaterial({ color: 0x8B4513 });
    const trunk = new THREE.Mesh(geometry, material);
    trunk.rotateX(Math.PI / 2);
    trunk.position.z = 10;
    trunk.updateMatrix();
    root.add(trunk);

    // Canopy
    const geometryCanop = new THREE.SphereGeometry(topHeight, topHeight, 10);
    const materialCanop = new THREE.MeshPhongMaterial({ color: 0x00aa00 });
    const top = new THREE.Mesh(geometryCanop, materialCanop);
    top.position.z = trunkHeight - (topHeight / 3) + 10;
    top.updateMatrix();
    root.add(top);

    return root;
}
describe('Feature2Mesh', function () {
    const parsed = GeoJsonParser.parse(geojson, { in: { crs: 'EPSG:3946' }, out: { crs: 'EPSG:3946', buildExtent: true, mergeFeatures: false, structure: '3d' } });
    const parsed2 = GeoJsonParser.parse(geojson2, { in: { crs: 'EPSG:3946' }, out: { crs: 'EPSG:3946', buildExtent: true, mergeFeatures: false, structure: '3d' } });
    const parsed3 = GeoJsonParser.parse(geojson3, { in: { crs: 'EPSG:3946' }, out: { crs: 'EPSG:3946', buildExtent: true, mergeFeatures: false, structure: '3d' } });
    // Line-only collection in EPSG:4326 for extruded line tests
    const parsedLine = GeoJsonParser.parse(
        {
            type: 'FeatureCollection',
            features: [{
                type: 'Feature',
                geometry: { type: 'LineString', coordinates: [[0, 0], [1, 0], [2, 0]] },
                properties: {},
            }],
        },
        { in: { crs: 'EPSG:4326' }, out: { crs: 'EPSG:4326', buildExtent: true, mergeFeatures: false, structure: '3d' } },
    );

    it('rect mesh area should match geometry extent', function (done) {
        parsed
            .then((collection) => {
                const mesh = Feature2Mesh.convert()(collection).meshes;
                const extentSize = collection.extent.planarDimensions();

                assert.equal(
                    extentSize.x * extentSize.y,
                    computeAreaOfMesh(mesh.children[0]));
                done();
            }).catch(done);
    });

    it('square mesh area should match geometry extent minus holes', function (done) {
        parsed
            .then((collection) => {
                const mesh = Feature2Mesh.convert()(collection).meshes;

                const noHoleArea = computeAreaOfMesh(mesh.children[0]);
                const holeArea = computeAreaOfMesh(mesh.children[1]);
                const meshWithHoleArea = computeAreaOfMesh(mesh.children[2]);

                assert.equal(
                    noHoleArea - holeArea, meshWithHoleArea,
                );
                done();
            }).catch(done);
    });

    it('convert points, lines and mesh', function (done) {
        parsed2
            .then((collection) => {
                const mesh = Feature2Mesh.convert()(collection).meshes;
                assert.equal(mesh.children[0].type, 'Points');
                assert.equal(mesh.children[1].type, 'LineSegments');
                assert.equal(mesh.children[2].type, 'Mesh');
                done();
            }).catch(done);
    });

    it('convert to instanced meshes', function (done) {
        const styleModel3D = {
            model: { object: makeTree() },
        };
        parsed3
            .then((collection) => {
                const mesh = Feature2Mesh.convert({ style: styleModel3D })(collection).meshes;

                let isInstancedMesh = false;
                mesh.traverse((obj) => {
                    if (obj.isInstancedMesh) {
                        isInstancedMesh = true;
                        return null;
                    }
                },
                );
                assert.ok(isInstancedMesh);
                assert.equal(mesh.children.length, 3);
                done();
            }).catch(done);
    });

    it('polygon without fill color is white', function (done) {
        parsed
            .then((collection) => {
                const mesh = Feature2Mesh.convert()(collection).meshes.children[0];
                const colors = mesh.geometry.getAttribute('color').array;
                assert.ok(colors.length > 0);
                assert.ok(colors.every(c => c === 255));
                done();
            }).catch(done);
    });

    it('extruded polygon without fill color has a white top and a half-dark base', function (done) {
        parsed
            .then((collection) => {
                const style = { fill: { extrusion_height: 50 } };
                const mesh = Feature2Mesh.convert({ style })(collection).meshes.children[0];
                const colors = mesh.geometry.getAttribute('color').array;
                const base = colors.subarray(0, colors.length / 2);
                const top = colors.subarray(colors.length / 2);
                assert.ok(top.length > 0);
                assert.ok(top.every(c => c === 255));
                assert.ok(base.every(c => c === 127));
                done();
            }).catch(done);
    });

    it('polygon becomes white when its fill color is removed', function (done) {
        parsed
            .then((collection) => {
                const layer = {
                    style: new Style({ fill: { color: 'red' } }),
                    convert: Feature2Mesh.convert(),
                };
                const mesh = layer.convert.call(layer, collection).meshes.children[0];
                const colors = mesh.geometry.getAttribute('color').array;
                assert.deepEqual([...colors.subarray(0, 3)], [255, 0, 0]);

                layer.style.fill.color = undefined;
                applyStyle(mesh, collection, layer.style, ['color']);
                assert.ok(colors.every(c => c === 255));
                done();
            }).catch(done);
    });

    it('update polygon color and altitude', function (done) {
        parsed
            .then((collection) => {
                const layer = {
                    style: new Style(),
                    convert: Feature2Mesh.convert(),
                };
                const featureNode = layer.convert.call(layer, collection);
                const featureMesh = featureNode.meshes.children[0];

                const colorAttr = featureMesh.geometry.getAttribute('color');
                const posAttr = featureMesh.geometry.getAttribute('position');
                const initialColorVersion = colorAttr.version;
                const initialPosVersion = posAttr.version;

                layer.style.fill.color = 'red';
                layer.style.fill.base_altitude = 100;
                applyStyle(featureMesh, collection, layer.style, ['color', 'position']);

                assert.equal(colorAttr.array[0], 255);
                assert.equal(colorAttr.array[1], 0);
                assert.equal(colorAttr.array[2], 0);
                assert.equal(posAttr.array[2], 100);
                assert.ok(colorAttr.version > initialColorVersion);
                assert.ok(posAttr.version > initialPosVersion);
                done();
            }).catch(done);
    });

    it('update extruded polygon', function (done) {
        parsed
            .then((collection) => {
                const layer = {
                    style: new Style({
                        fill: { extrusion_height: 50 },
                    }),
                    convert: Feature2Mesh.convert(),
                };
                const featureNode = layer.convert.call(layer, collection);
                const featureMesh = featureNode.meshes.children[0];

                const colorAttr = featureMesh.geometry.getAttribute('color');
                const posAttr = featureMesh.geometry.getAttribute('position');
                const initialColorVersion = colorAttr.version;
                const initialPosVersion = posAttr.version;

                const vertexCount = posAttr.count;
                const halfCount = vertexCount / 2;
                const topZ = posAttr.array[halfCount * 3 + 2];

                layer.style.fill.extrusion_height = 150;
                applyStyle(featureMesh, collection, layer.style, ['position']);

                const updatedTopZ = posAttr.array[halfCount * 3 + 2];
                assert.equal(updatedTopZ - topZ, 100);
                assert.ok(posAttr.version > initialPosVersion);
                assert.equal(colorAttr.version, initialColorVersion);
                done();
            }).catch(done);
    });

    it('update point and line features', function (done) {
        parsed2
            .then((collection) => {
                const layer = {
                    style: new Style(),
                    convert: Feature2Mesh.convert(),
                };
                const featureNode = layer.convert.call(layer, collection);

                const pointMesh = featureNode.meshes.children[0];
                const lineMesh = featureNode.meshes.children[1];

                const pointColorAttr = pointMesh.geometry.getAttribute('color');
                const lineColorAttr = lineMesh.geometry.getAttribute('color');
                const pointPosAttr = pointMesh.geometry.getAttribute('position');
                const linePosAttr = lineMesh.geometry.getAttribute('position');

                const initialPointColorVersion = pointColorAttr.version;
                const initialPointPosVersion = pointPosAttr.version;
                const initialLineColorVersion = lineColorAttr.version;
                const initialLinePosVersion = linePosAttr.version;

                layer.style.point.color = 'lime'; // not 'green'
                layer.style.point.base_altitude = 50;
                applyStyle(pointMesh, collection, layer.style, ['color', 'position']);

                layer.style.stroke.color = 'blue';
                layer.style.stroke.base_altitude = 75;
                applyStyle(lineMesh, collection, layer.style, ['color', 'position']);

                assert.equal(pointColorAttr.array[0], 0);
                assert.equal(pointColorAttr.array[1], 255);
                assert.equal(pointColorAttr.array[2], 0);
                assert.equal(pointPosAttr.array[2], 50);
                assert.ok(pointColorAttr.version > initialPointColorVersion);
                assert.ok(pointPosAttr.version > initialPointPosVersion);

                assert.equal(lineColorAttr.array[0], 0);
                assert.equal(lineColorAttr.array[1], 0);
                assert.equal(lineColorAttr.array[2], 255);
                assert.equal(linePosAttr.array[2], 75);
                assert.ok(lineColorAttr.version > initialLineColorVersion);
                assert.ok(linePosAttr.version > initialLinePosVersion);
                done();
            }).catch(done);
    });

    it('line with extrusion_radius produces an indexed Mesh', function (done) {
        parsedLine
            .then((collection) => {
                const layer = {
                    style: new Style({ stroke: { extrusion_radius: 5, color: 'red' } }),
                    convert: Feature2Mesh.convert(),
                };
                const featureNode = layer.convert.call(layer, collection);
                const mesh = featureNode.meshes.children[0];
                assert.equal(mesh.type, 'Mesh');
                assert.ok(mesh.geometry.index !== null);
                assert.ok(mesh.geometry.attributes.position.count > 0);
                done();
            }).catch(done);
    });

    it('round line caps produce more vertices than butt caps', function (done) {
        parsedLine
            .then((collection) => {
                const layerButt = {
                    style: new Style({ stroke: { extrusion_radius: 5, color: 'red', line_cap: 'butt' } }),
                    convert: Feature2Mesh.convert(),
                };
                const layerRound = {
                    style: new Style({ stroke: { extrusion_radius: 5, color: 'red', line_cap: 'round' } }),
                    convert: Feature2Mesh.convert(),
                };
                const buttCount = layerButt.convert.call(layerButt, collection).meshes.children[0].geometry.attributes.position.count;
                const roundCount = layerRound.convert.call(layerRound, collection).meshes.children[0].geometry.attributes.position.count;
                assert.ok(roundCount > buttCount, `expected round (${roundCount}) > butt (${buttCount})`);
                done();
            }).catch(done);
    });

    it('rebuildMeshTopology replaces flat line with extruded mesh', function (done) {
        parsedLine
            .then((collection) => {
                const layer = {
                    style: new Style({ stroke: { color: 'red' } }),
                    convert: Feature2Mesh.convert(),
                };
                const featureNode = layer.convert.call(layer, collection);
                assert.equal(featureNode.meshes.children[0].type, 'LineSegments');

                const extrudedStyle = new Style({ stroke: { extrusion_radius: 5, color: 'red' } });
                rebuildMeshTopology(featureNode, extrudedStyle);
                assert.equal(featureNode.meshes.children[0].type, 'Mesh');
                done();
            }).catch(done);
    });
});
