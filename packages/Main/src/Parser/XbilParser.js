import * as THREE from 'three';
import {
    readTextureValueWithBilinearFiltering,
    decodeTerrainRGB,
    readImageRegion,
    TERRAIN_RGB_MIN_ELEVATION,
    TERRAIN_RGB_MAX_ELEVATION,
} from 'Utils/DEMUtils';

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
 * Calculates conservative bounds for a Terrain-RGB texture.
 * The scan includes the texels touched by linear filtering at the pitch borders.
 */
function computeTerrainRGBMinMax(texture, pitch, options) {
    const { width, height, data } = texture.image;
    const lower = Math.max(options.zmin ?? -Infinity, TERRAIN_RGB_MIN_ELEVATION);
    const upper = Math.min(options.zmax ?? Infinity, TERRAIN_RGB_MAX_ELEVATION);

    const minX = THREE.MathUtils.clamp(Math.floor(pitch.x * width - 0.5), 0, width - 1);
    const maxX = THREE.MathUtils.clamp(Math.ceil((pitch.x + pitch.z) * width - 0.5), 0, width - 1);
    const minY = THREE.MathUtils.clamp(Math.floor(pitch.y * height - 0.5), 0, height - 1);
    const maxY = THREE.MathUtils.clamp(Math.ceil((pitch.y + pitch.w) * height - 0.5), 0, height - 1);
    const regionWidth = maxX - minX + 1;
    const regionHeight = maxY - minY + 1;

    let pixels;
    let first;
    let stride;
    if (data) {
        if (texture.format !== THREE.RGBAFormat || texture.type !== THREE.UnsignedByteType ||
            data.length !== width * height * 4) {
            throw new Error('Terrain-RGB data textures must contain 8-bit RGBA pixels');
        }
        pixels = data;
        first = minY * width + minX;
        stride = width;
    } else {
        pixels = readImageRegion(texture, minX, minY, regionWidth, regionHeight).data;
        first = 0;
        stride = regionWidth;
    }

    let min = Infinity;
    let max = -Infinity;
    for (let y = 0; y < regionHeight; y++) {
        for (let x = 0; x < regionWidth; x++) {
            const index = 4 * (first + y * stride + x);
            // Canvas may premultiply transparent PNG pixels and change their RGB bytes.
            if (!data && pixels[index + 3] !== 255) {
                return {
                    min: THREE.MathUtils.clamp(TERRAIN_RGB_MIN_ELEVATION, lower, upper),
                    max: THREE.MathUtils.clamp(TERRAIN_RGB_MAX_ELEVATION, lower, upper),
                };
            }
            const value = decodeTerrainRGB(pixels, index);
            min = Math.min(min, value);
            max = Math.max(max, value);
        }
    }

    if (min === Infinity || max === -Infinity) {
        return { min: null, max: null };
    }

    // Leave room for single-precision arithmetic in the vertex shader.
    return {
        min: THREE.MathUtils.clamp(min - 0.5, lower, upper),
        max: THREE.MathUtils.clamp(max + 0.5, lower, upper),
    };
}

/**
 * Calculates the minimum and maximum elevation of an XBIL or Terrain-RGB texture.
 *
 * @param      {THREE.Texture}   texture                     The texture to parse
 * @param      {THREE.Vector4}   pitch                       The pitch,  restrict zone to parse
 * @param      {object}          options                     Encoding and clamp values
 * @param      {number}          [options.noDataValue]       No data value
 * @param      {boolean}         [options.useTerrainRGBElevation] Decode Terrain-RGB pixels
 * @param      {number}          [options.zmin]   The minimum elevation value after which it will be clamped
 * @param      {number}          [options.zmax]   The maximum elevation value after which it will be clamped
 * @returns     {object}  The minimum and maximum elevation.
 */
export function computeMinMaxElevation(texture, pitch, options) {
    if (options.useTerrainRGBElevation) {
        return computeTerrainRGBMinMax(texture, pitch, options);
    }

    const { width, height, data } = texture.image;
    if (!data) {
        // Return null values means there's no elevation values.
        // They can't be determined.
        // Don't return 0 because the result will be wrong
        return { min: null, max: null };
    }

    // compute the minimum and maximum elevation on the 4 corners texture.
    let { min, max } = minMax4Corners(texture, pitch, options);

    const sizeX = Math.floor(pitch.z * width);

    if (sizeX > 2) {
        const sizeY = Math.floor(pitch.z * height);
        const xs = Math.floor(pitch.x * width);
        const ys = Math.floor(pitch.y * height);
        const inc = Math.max(Math.floor(sizeX / 32), 2);
        const limX = ys + sizeY;
        for (let y = ys; y < limX; y += inc) {
            const pit = y * (width || 0);
            let x = pit + xs;
            const limX = x + sizeX;
            for (x; x < limX; x += inc) {
                const val = data[x];
                if (val !== options.noDataValue) {
                    max = Math.max(max, val);
                    min = Math.min(min, val);
                }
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
export function insertSignificantValuesFromParent(data, dataParent = () => 0, noDataValue) {
    for (let i = 0, l = data.length; i < l; ++i) {
        if (data[i] === noDataValue) {
            data[i] = dataParent(i);
        }
    }
}
