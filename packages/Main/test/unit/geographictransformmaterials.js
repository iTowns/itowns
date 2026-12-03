import assert from 'assert';
import * as THREE from 'three';
import Tile from 'Core/Tile/Tile';
import {
    materialUnit,
    materialMercatorToWGS84,
    materialMercatorToWGS84Optimized,
} from 'Renderer/GeographicTransformMaterials';

const EPSILON = 1e-9;

function createTexture(extent) {
    const texture = new THREE.Texture();
    texture.extent = extent;
    return texture;
}

function assertMatrix(matrix, expected) {
    expected.forEach((value, i) => assert.ok(Math.abs(matrix.elements[i] - value) < EPSILON,
        `${matrix.elements} instead of ${expected}`));
}

function assertVector(vector, x, y) {
    assert.ok(Math.abs(vector.x - x) < EPSILON && Math.abs(vector.y - y) < EPSILON,
        `(${vector.x}, ${vector.y}) instead of (${x}, ${y})`);
}

describe('GeographicTransformMaterials', function () {
    const mercatorParent = new Tile('EPSG:3857', 9, 175, 260);
    const mercatorNorthWestChild = new Tile('EPSG:3857', 10, 350, 520);
    const mercatorSouthEastChild = new Tile('EPSG:3857', 10, 351, 521);

    describe('materialUnit, layer and tile in the same crs', function () {
        it('uses the crop shader', () => {
            assert.equal(materialUnit.defines.OPTIMIZED, 1);
            assert.equal(materialUnit.defines.EPSG_4326_EPSG_3857, undefined);
        });

        it('crops a texture inherited from the parent to the child extent', () => {
            materialUnit.setOutputExtent(mercatorNorthWestChild.toExtent('EPSG:3857'));
            materialUnit.setTexture(createTexture(mercatorParent));
            assertMatrix(materialUnit.uniforms.mapTransform.value, [0.5, 0, 0, 0, 0.5, 0, 0, 0.5, 1]);

            materialUnit.setOutputExtent(mercatorSouthEastChild.toExtent('EPSG:3857'));
            materialUnit.setTexture(createTexture(mercatorParent));
            assertMatrix(materialUnit.uniforms.mapTransform.value, [0.5, 0, 0, 0, 0.5, 0, 0.5, 0, 1]);
        });

        it('draws the whole texture when its extent is the tile extent', () => {
            materialUnit.setOutputExtent(mercatorNorthWestChild.toExtent('EPSG:3857'));
            materialUnit.setTexture(createTexture(mercatorNorthWestChild));
            assertMatrix(materialUnit.uniforms.mapTransform.value, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
        });
    });

    describe('materialMercatorToWGS84Optimized, mercator layer on a small WGS84 tile', function () {
        it('uses the crop shader', () => {
            assert.equal(materialMercatorToWGS84Optimized.defines.OPTIMIZED, 1);
            assert.equal(materialMercatorToWGS84Optimized.defines.EPSG_4326_EPSG_3857, 1);
        });

        it('crops a texture inherited from the parent to the child extent', () => {
            materialMercatorToWGS84Optimized.setOutputExtent(mercatorNorthWestChild.toExtent('EPSG:4326'));
            materialMercatorToWGS84Optimized.setTexture(createTexture(mercatorParent));
            const [scaleX, , , , scaleY, , offsetX, offsetY] = materialMercatorToWGS84Optimized.uniforms.mapTransform.value.elements;

            // The longitude is linear in both crs: the crop is the exact half.
            assert.ok(Math.abs(scaleX - 0.5) < EPSILON);
            assert.ok(Math.abs(offsetX) < EPSILON);
            // The latitude is not: the north half of a northern mercator tile
            // spans less than half of its latitudes, up to its north edge.
            assert.ok(scaleY < 0.5);
            assert.ok(Math.abs(offsetY + scaleY - 1) < EPSILON);
        });
    });

    describe('materialMercatorToWGS84, mercator layer on a large WGS84 tile', function () {
        const output = mercatorNorthWestChild.toExtent('EPSG:4326');
        const texture = createTexture(mercatorParent);
        const textureExtent = mercatorParent.toExtent('EPSG:3857');

        before(() => {
            materialMercatorToWGS84.setOutputExtent(output);
            materialMercatorToWGS84.setTexture(texture);
        });

        it('uses the reprojection shader', () => {
            assert.equal(materialMercatorToWGS84.defines.OPTIMIZED, undefined);
            assert.equal(materialMercatorToWGS84.defines.EPSG_4326_EPSG_3857, 1);
            assert.equal(materialMercatorToWGS84.uniforms.tDiffuse.value, texture);
        });

        it('maps the output uv to the output longitude and latitude in radians', () => {
            const localUvToWorld = materialMercatorToWGS84.uniforms.localUvToWorldTransform.value;
            assertVector(new THREE.Vector3(0, 0, 1).applyMatrix3(localUvToWorld),
                THREE.MathUtils.degToRad(output.west), THREE.MathUtils.degToRad(output.south));
            assertVector(new THREE.Vector3(1, 1, 1).applyMatrix3(localUvToWorld),
                THREE.MathUtils.degToRad(output.east), THREE.MathUtils.degToRad(output.north));
        });

        it('maps the texture extent in mercator to the texture uv', () => {
            const mapToUv = materialMercatorToWGS84.uniforms.mapToUvTransform.value;
            assertVector(new THREE.Vector3(textureExtent.west, textureExtent.south, 1).applyMatrix3(mapToUv), 0, 0);
            assertVector(new THREE.Vector3(textureExtent.east, textureExtent.north, 1).applyMatrix3(mapToUv), 1, 1);
        });

        it('does not crop with mapTransform', () => {
            assert.ok(materialMercatorToWGS84.uniforms.mapTransform.value.equals(new THREE.Matrix3()));
        });
    });
});
