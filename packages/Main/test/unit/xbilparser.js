import assert from 'assert';
import * as THREE from 'three';
import { computeMinMaxElevation } from 'Parser/XbilParser';

describe('XbilParser computeMinMaxElevation', function () {
    const size = 16;
    // Rows are stored from the north: the 4 northernmost rows are the highest.
    const data = Array.from({ length: size * size }, (_, i) => (Math.floor(i / size) < 4 ? 100 : 10));
    const texture = { image: { width: size, height: size, data } };
    const options = {};

    // Crop given as uv transform: offset from the south-west corner.
    const crop = (offsetX, offsetY, scaleX, scaleY) =>
        new THREE.Matrix3().setUvTransform(offsetX, offsetY, scaleX, scaleY, 0, 0, 0);

    it('should read the whole texture with an identity transform', () => {
        assert.deepEqual(computeMinMaxElevation(texture, crop(0, 0, 1, 1), options), { min: 10, max: 100 });
    });

    it('should read the northern rows for a crop offset to the north', () => {
        assert.equal(computeMinMaxElevation(texture, crop(0, 0.5, 1, 0.5), options).max, 100);
    });

    it('should not read the northern rows for a crop offset to the south', () => {
        assert.equal(computeMinMaxElevation(texture, crop(0, 0, 1, 0.5), options).max, 10);
    });

    it('should not miss an isolated peak inside the crop', () => {
        const peak = data.slice();
        peak[5 * size + 7] = 500;
        const peakTexture = { image: { width: size, height: size, data: peak } };
        assert.equal(computeMinMaxElevation(peakTexture, crop(0, 0, 1, 1), options).max, 500);
    });

    it('should ignore noData values and clamp to zmin / zmax', () => {
        const noData = data.slice();
        noData[0] = -9999;
        const noDataTexture = { image: { width: size, height: size, data: noData } };
        const result = computeMinMaxElevation(noDataTexture, crop(0, 0, 1, 1), { noDataValue: -9999, zmax: 50 });
        assert.deepEqual(result, { min: 10, max: 50 });
    });

    it('should return null values without data', () => {
        const result = computeMinMaxElevation({ image: { width: size, height: size } }, crop(0, 0, 1, 1), options);
        assert.deepEqual(result, { min: null, max: null });
    });
});
