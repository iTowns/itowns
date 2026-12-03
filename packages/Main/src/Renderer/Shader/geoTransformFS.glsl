precision highp float;

varying vec2 vUv;

uniform sampler2D tDiffuse;
uniform mat3 localUvToWorldTransform;
uniform mat3 mapToUvTransform;
uniform mat3 mapTransform;
uniform float opacity;
uniform bool premultipliedTexture;

#ifdef EPSG_4326_EPSG_3857

// Precomputed constant for converting latitude to Y in Mercator projection
// The constant is derived from the formula for the Mercator projection:
// y = R * ln(tan(pi/4 + lat/2))
// where R is the Earth's radius (approximately 6378137 meters)
const float R = 6378137.0;

// and the factor 0.69314718 is ln(2) to convert from natural log to log base 2
// 20037508.34 is maximum extent size in Mercator projection
const float CTOYL = R * 0.69314718 * 0.5;


// world WGS84 to Mercator
vec3 WGS84_TO_Mercator(vec3 coordinates_WGS84) {
    vec3 mercatorCoordinates;

    float s = sin(coordinates_WGS84.y);

    mercatorCoordinates.x = R * coordinates_WGS84.x;

    mercatorCoordinates.y = log2((1.0 + s) / (1.0 - s)) * CTOYL;

    mercatorCoordinates.z = coordinates_WGS84.z;

    return mercatorCoordinates;
}

// Longitude is linear in both projections: mapTransform crops it to the
// extent of the texture, which can be larger than the output (inherited texture).
// vec2 MERCATOR_TO_UV(mat3 mapToUvTransform, mat3 mapTransform, vec2 uvMesh, vec3 MERCATOR) {
vec2 MERCATOR_TO_UV(mat3 mapTransform, vec3 MERCATOR) {

    return (mapTransform * MERCATOR).xy;

}

#endif

// Crops the texture to the output: mapTransform maps the output uv to the
// texture uv, the texture extent being larger than the output when inherited.
vec2 optimized(mat3 mapTransform, vec2 uvMesh) {

    return ( mapTransform * vec3( uvMesh, 1 ) ).xy;

}

void main() {

    #ifdef OPTIMIZED

    vec2 vMapUv = optimized( mapTransform, vUv);

    #else

    // world view coordinates

    vec3 WGS84;

    // coordinates in input map EPSG
    vec3 MERCATOR;

    // local uv mesh to world view EPSG

    WGS84 = localUvToWorldTransform * vec3(vUv, 1.0);

    // world view EPSG to input map EPSG

    MERCATOR = WGS84_TO_Mercator(WGS84);

    // input raster EPSG to local texture

    vec2 vMapUv = MERCATOR_TO_UV(mapToUvTransform, MERCATOR);

    #endif

    if (vMapUv.y < 0.0 || vMapUv.y > 1.0 || vMapUv.x < 0.0 || vMapUv.x > 1.0) {
        // break if out of texture
        discard;
    } else {
        gl_FragColor = texture2D(tDiffuse, vMapUv);
        // The material blends premultiplied colors (premultipliedAlpha).
        if (!premultipliedTexture) {
            gl_FragColor.rgb *= gl_FragColor.a;
        }
        gl_FragColor *= opacity;
    }
}