import { readTextureValueWithBilinearFiltering } from 'Utils/DEMUtils';

/**
 * @import * as THREE from 'three'
 */

function minMax4Corners(texture, pitch, options) {
    const u = pitch.x;
    const v = pitch.y;
    const w = pitch.z;
    const z = [
        readTextureValueWithBilinearFiltering(options, texture, u, v),
        readTextureValueWithBilinearFiltering(options, texture, u + w, v),
        readTextureValueWithBilinearFiltering(options, texture, u + w, v + w),
        readTextureValueWithBilinearFiltering(options, texture, u, v + w),
    ].filter(val => val != undefined);

    if (z.length) {
        return { min: Math.min(...z), max: Math.max(...z) };
    } else {
        return {
            min: Infinity,
            max: -Infinity,
        };
    }
}

/**
 * Calculates the minimum maximum texture elevation with xbil data
 *
 * @param      {THREE.Texture}   texture                     The texture to parse
 * @param      {THREE.Matrix3}   pitch                       The crop of the texture as a uv transform (origin at the south-west corner)
 * @param      {object}          options                     No data value and clamp values
 * @param      {number}          options.noDataValue         No data value
 * @param      {number}          [options.zmin]   The minimum elevation value after which it will be clamped
 * @param      {number}          [options.zmax]   The maximum elevation value after which it will be clamped
 * @returns     {object}  The minimum and maximum elevation.
 */
export function computeMinMaxElevation(texture, pitch, options) {
    const { width, height, data } = texture.image;
    if (!data) {
        // Return null values means there's no elevation values.
        // They can't be determined.
        // Don't return 0 because the result will be wrong
        return { min: null, max: null };
    }

    const [scaleX, scaleY, offsetX, offsetY] =
        [pitch.elements[0], pitch.elements[4], pitch.elements[6], pitch.elements[7]];
    // Rows are stored from the north whereas the pitch origin is the south.
    // A half texel margin covers the bilinear filtering on the crop borders.
    const xMin = Math.max(0, Math.floor(offsetX * width - 0.5));
    const xMax = Math.min(width - 1, Math.floor((offsetX + scaleX) * width - 0.5) + 1);
    const yMin = Math.max(0, Math.floor((1 - offsetY - scaleY) * height - 0.5));
    const yMax = Math.min(height - 1, Math.floor((1 - offsetY) * height - 0.5) + 1);

    let min = Infinity;
    let max = -Infinity;
    for (let y = yMin; y <= yMax; y++) {
        for (let x = xMin, i = y * width + xMin; x <= xMax; x++, i++) {
            const val = data[i];
            if (val !== options.noDataValue && Number.isFinite(val)) {
                max = Math.max(max, val);
                min = Math.min(min, val);
            }
        }
    }

    // Clamp values to zmin and zmax values configured in ElevationLayer
    if (options.zmin != null) {
        if (min < options.zmin) { min = options.zmin; }
        if (max < options.zmin) { max = options.zmin; }
    }

    if (options.zmax != null) {
        if (min > options.zmax) { min = options.zmax; }
        if (max > options.zmax) { max = options.zmax; }
    }

    if (max === -Infinity || min === Infinity) {
        // Return null values means the elevation values are incoherent
        // They can't be determined.
        // Don't return 0, -Infinity or Infinity because the result will be wrong
        return { min: null, max: null };
    } else {
        return { min, max };
    }
}

// We check if the elevation texture has some significant values through corners
export function checkNodeElevationTextureValidity(data, noDataValue) {
    const l = data.length;
    return data[0] > noDataValue &&
        data[l - 1] > noDataValue &&
        data[Math.sqrt(l) - 1] > noDataValue &&
        data[l - Math.sqrt(l)] > noDataValue;
}

// This function replaces noDataValue by significant values from parent texture (or 0)
export function insertSignificantValuesFromParent(data, dataParent, noDataValue) {
    const getParentValue = dataParent ?? (() => 0);
    for (let i = 0, l = data.length; i < l; ++i) {
        if (data[i] === noDataValue) {
            data[i] = getParentValue(i);
        }
    }
}
