import * as THREE from 'three';
import PointsVS from 'Renderer/Shader/PointsVS.glsl';
import PointsFS from 'Renderer/Shader/PointsFS.glsl';
import CommonMaterial from 'Renderer/CommonMaterial';
import { createContext2D } from 'Utils/CanvasUtils';
import Gradients from 'Utils/Gradients';

export const PNTS_MODE = {
    COLOR: 0,
    INTENSITY: 1,
    CLASSIFICATION: 2,
    ELEVATION: 3,
    RETURN_NUMBER: 4,
    RETURN_TYPE: 5,
    RETURN_COUNT: 6,
    POINT_SOURCE_ID: 7,
    SCAN_ANGLE: 8,
    NORMAL: 9,
} as const;

export type PntsMode = typeof PNTS_MODE[keyof typeof PNTS_MODE];

export const PNTS_SHAPE = {
    CIRCLE: 0,
    SQUARE: 1,
} as const;

export type PntsShape = typeof PNTS_SHAPE[keyof typeof PNTS_SHAPE];

export const PNTS_SIZE_MODE = {
    VALUE: 0,
    ATTENUATED: 1,
    ADAPTIVE: 2,
} as const;

export type PntsSizeMode = typeof PNTS_SIZE_MODE[keyof typeof PNTS_SIZE_MODE];

/**
 * Every lidar point can have a classification assigned to it that defines
 * the type of object that has reflected the laser pulse. Lidar points can be
 * classified into a number of categories including bare earth or ground,
 * top of canopy, and water. The different classes are defined using numeric
 * integer codes in the files.
 *
 * @category Points
 */
export interface Classification {
    /** Category visibility. */
    visible: boolean;
    /** Category name. */
    name: string;
    /** Category color. */
    color: THREE.Color;
    /** Category opacity. */
    opacity: number;
}

/**
 * Lookup table from a discrete point value (e.g. a classification code) to
 * its {@link Classification}. `DEFAULT` is used for values without an entry.
 *
 * @category Points
 */
export interface Scheme {
    [value: number]: Classification;
    DEFAULT?: Classification;
}

/** A gradient, as a list of `[stop, color]` pairs with stops in `[0, 1]`. */
export type Gradient = readonly (readonly [number, THREE.Color])[];

export const ClassificationScheme = {
    DEFAULT: {
        0: { visible: true, name: 'never classified', color: new THREE.Color(0.5,  0.5,  0.5), opacity: 1.0 },
        1: { visible: true, name: 'unclassified', color: new THREE.Color(0.5,  0.5,  0.5), opacity: 1.0 },
        2: { visible: true, name: 'ground', color: new THREE.Color(0.63, 0.32, 0.18), opacity: 1.0 },
        3: { visible: true, name: 'low vegetation', color: new THREE.Color(0.0,  1.0,  0.0), opacity: 1.0 },
        4: { visible: true, name: 'medium vegetation', color: new THREE.Color(0.0,  0.8,  0.0), opacity: 1.0 },
        5: { visible: true, name: 'high vegetation', color: new THREE.Color(0.0,  0.6,  0.0), opacity: 1.0 },
        6: { visible: true, name: 'building', color: new THREE.Color(1.0,  0.66, 0.0), opacity: 1.0 },
        7: { visible: true, name: 'low point(noise)', color: new THREE.Color(1.0,  0.0,  1.0), opacity: 1.0 },
        8: { visible: true, name: 'key-point', color: new THREE.Color(1.0,  0.0,  0.0), opacity: 1.0 },
        9: { visible: true, name: 'water', color: new THREE.Color(0.0,  0.0,  1.0), opacity: 1.0 },
        10: { visible: true, name: 'rail', color: new THREE.Color(0.8,  0.8,  1.0), opacity: 1.0 },
        11: { visible: true, name: 'road Surface', color: new THREE.Color(0.4,  0.4,  0.7), opacity: 1.0 },
        12: { visible: true, name: 'overlap', color: new THREE.Color(1.0,  1.0,  0.0), opacity: 1.0 },
        DEFAULT: { visible: true, name: 'default', color: new THREE.Color(0.3, 0.6, 0.6), opacity: 1.0 },
    } as Scheme,
};

const white = new THREE.Color(1.0,  1.0,  1.0);

const DiscreteScheme = {
    DEFAULT: {
        0: { visible: true, name: '0', color: new THREE.Color('rgb(67, 99, 216)'), opacity: 1.0 },
        1: { visible: true, name: '1', color: new THREE.Color('rgb(60, 180, 75);'), opacity: 1.0 },
        2: { visible: true, name: '2', color: new THREE.Color('rgb(255, 255, 25)'), opacity: 1.0 },
        3: { visible: true, name: '3', color: new THREE.Color('rgb(145, 30, 180)'), opacity: 1.0 },
        4: { visible: true, name: '4', color: new THREE.Color('rgb(245, 130, 49)'), opacity: 1.0 },
        5: { visible: true, name: '5', color: new THREE.Color('rgb(230, 25, 75)'), opacity: 1.0 },
        6: { visible: true, name: '6', color: new THREE.Color('rgb(66, 212, 244)'), opacity: 1.0 },
        7: { visible: true, name: '7', color: new THREE.Color('rgb(240, 50, 230)'), opacity: 1.0 },
        DEFAULT: { visible: true, name: 'default', color: white, opacity: 1.0 },
    } as Scheme,
};

// Taken from Potree. Copyright (c) 2011-2020, Markus Schütz All rights reserved.
// https://github.com/potree/potree/blob/develop/src/materials/PointCloudMaterial.js
function generateGradientTexture(gradient: Gradient): THREE.CanvasTexture {
    const size = 64;

    // create canvas
    const context = createContext2D(size, size);

    // draw gradient
    context.rect(0, 0, size, size);
    const ctxGradient = context.createLinearGradient(0, 0, size, size);

    for (let i = 0; i < gradient.length; i++) {
        const step = gradient[i];

        ctxGradient.addColorStop(step[0], `#${step[1].getHexString()}`);
    }

    context.fillStyle = ctxGradient;
    context.fill();

    const texture = new THREE.CanvasTexture(context.canvas);
    texture.needsUpdate = true;

    texture.minFilter = THREE.LinearFilter;

    return texture;
}

function recomputeTexture(scheme: Scheme, texture: THREE.DataTexture, nbClass?: number) {
    const data = texture.image.data as Uint8Array;
    const width = texture.image.width;
    if (!nbClass) { nbClass = Object.keys(scheme).length; }

    texture.userData.transparent = false;
    for (let i = 0; i < width; i++) {
        let color;
        let opacity;

        if (scheme[i]) {
            color = scheme[i].color;
            opacity = scheme[i].opacity;
        } else if (scheme[i % nbClass]) {
            color = scheme[i % nbClass].color;
            opacity = scheme[i % nbClass].opacity;
        } else if (scheme.DEFAULT) {
            color = scheme.DEFAULT.color;
            opacity = scheme.DEFAULT.opacity;
        } else {
            color = white;
            opacity = 1.0;
        }

        const j = 4 * i;
        data[j + 0] = Math.trunc(255 * color.r);
        data[j + 1] = Math.trunc(255 * color.g);
        data[j + 2] = Math.trunc(255 * color.b);
        data[j + 3] = Math.trunc(255 * opacity);

        if (opacity < 1.0) {
            texture.userData.transparent = true;
        }
    }
    texture.needsUpdate = true;
}

function createLUTTexture(width: number, format: THREE.PixelFormat, channels: number) {
    const texture = new THREE.DataTexture(new Uint8Array(width * channels), width, 1, format);
    texture.needsUpdate = true;
    texture.magFilter = THREE.NearestFilter;
    return texture;
}

// A type (not an interface) to be assignable to ShaderMaterial's indexed `uniforms`.
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type PointsMaterialUniforms = {
    // THREE.PointsMaterial uniforms (THREE.UniformsLib.points)
    diffuse: THREE.IUniform<THREE.Color>;
    opacity: THREE.IUniform<number>;
    size: THREE.IUniform<number>;
    scale: THREE.IUniform<number>;
    map: THREE.IUniform<THREE.Texture | null>;
    alphaMap: THREE.IUniform<THREE.Texture | null>;
    alphaMapTransform: THREE.IUniform<THREE.Matrix3>;
    alphaTest: THREE.IUniform<number>;
    uvTransform: THREE.IUniform<THREE.Matrix3>;
    // THREE.UniformsLib.fog
    fogDensity: THREE.IUniform<number>;
    fogNear: THREE.IUniform<number>;
    fogFar: THREE.IUniform<number>;
    fogColor: THREE.IUniform<THREE.Color>;

    mode: THREE.IUniform<PntsMode>;
    shape: THREE.IUniform<PntsShape>;
    picking: THREE.IUniform<boolean>;
    intensityRange: THREE.IUniform<THREE.Vector2>;
    elevationRange: THREE.IUniform<THREE.Vector2>;
    angleRange: THREE.IUniform<THREE.Vector2>;
    sizeMode: THREE.IUniform<PntsSizeMode>;
    minAttenuatedSize: THREE.IUniform<number>;
    maxAttenuatedSize: THREE.IUniform<number>;
    gamma: THREE.IUniform<number>;
    ambientBoost: THREE.IUniform<number>;

    // Adaptive point size uniforms
    nodeSpacing: THREE.IUniform<number>;
    nodeSize: THREE.IUniform<THREE.Vector3>;
    nodeStartOffset: THREE.IUniform<number>;
    nodeBBoxMin: THREE.IUniform<THREE.Vector3>;

    classificationTexture: THREE.IUniform<THREE.DataTexture>;
    discreteTexture: THREE.IUniform<THREE.DataTexture>;
    visibilityTexture: THREE.IUniform<THREE.DataTexture>;
    visibleNodes: THREE.IUniform<THREE.DataTexture>;
    gradientTexture: THREE.IUniform<THREE.CanvasTexture>;
};

type LibUniformName = 'diffuse' | 'opacity' | 'size' | 'scale' | 'map' | 'alphaMap'
    | 'alphaMapTransform' | 'alphaTest' | 'uvTransform'
    | 'fogDensity' | 'fogNear' | 'fogFar' | 'fogColor';

/**
 * Options of {@link PointsMaterial}. Any other
 * `THREE.ShaderMaterial` parameter is passed through.
 *
 * @category Points
 */
export interface PointsMaterialOptions extends THREE.ShaderMaterialParameters {
    /** Point size. Default to `1`. */
    size?: number;
    /** Display mode. Default to `PNTS_MODE.COLOR`. */
    mode?: PntsMode;
    /** Rendered points shape. Default to `PNTS_SHAPE.CIRCLE`. */
    shape?: PntsShape;
    /** LUT for point classification colorization. */
    classificationScheme?: Scheme;
    /** LUT for other discrete point values colorization. */
    discreteScheme?: Scheme;
    /**
     * Named gradients added to the available {@link PointsMaterial.gradients}.
     * The gradient used for continuous point values is the first one (the
     * 'SPECTRAL' gradient from `Utils/Gradients` when not set).
     */
    gradient?: Record<string, Gradient>;
    /**
     * Point cloud size mode. Default to `PNTS_SIZE_MODE.ATTENUATED`.
     * `VALUE` uses constant size, `ATTENUATED` computes size depending on
     * distance from point to camera and `ADAPTIVE` computes the point size on
     * a per-point basis rather than on a per-node basis.
     * **Warning:** `ADAPTIVE` works only if the point cloud is an octree.
     */
    sizeMode?: PntsSizeMode;
    /** Minimum scale used by 'ATTENUATED' size mode. Default to `3`. */
    minAttenuatedSize?: number;
    /** Maximum scale used by 'ATTENUATED' size mode. Default to `10`. */
    maxAttenuatedSize?: number;
    /** Intensity range. Default to `[1, 65536]`. */
    intensityRange?: THREE.Vector2;
    /** Elevation range. Default to `[0, 1000]`. */
    elevationRange?: THREE.Vector2;
    /** Scan angle range. Default to `[-90, 90]`. */
    angleRange?: THREE.Vector2;
    /** Gamma correction. Default to `1`. */
    gamma?: number;
    /** Scale used by 'ATTENUATED' size mode. */
    scale?: number;
    /** Ambient light boost. Default to `0`. */
    ambientBoost?: number;
}

// Narrows the `uniforms` type inherited from THREE.ShaderMaterial. This is done
// by declaration merging as Babel doesn't support `declare` fields here.
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
interface PointsMaterial {
    uniforms: PointsMaterialUniforms;
}

/**
 * @category Points
 *
 * @example
 * // change color category classification
 * const pointMaterial = new PointsMaterial();
 * pointMaterial.classificationScheme[3].color.setStyle('red');
 * pointMaterial.recomputeClassification();
 */
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
class PointsMaterial extends THREE.ShaderMaterial {
    /** Color scheme for point classification values. */
    classificationScheme: Scheme;
    /** Color scheme for all other discrete values. */
    discreteScheme: Scheme;
    /** Descriptions of all available gradients. */
    gradients: Record<string, Gradient>;

    constructor(options: PointsMaterialOptions = {}) {
        const {
            intensityRange = new THREE.Vector2(1, 65536),
            elevationRange = new THREE.Vector2(0, 1000),
            angleRange = new THREE.Vector2(-90, 90),
            classificationScheme = ClassificationScheme.DEFAULT,
            discreteScheme = DiscreteScheme.DEFAULT,
            size = 1,
            mode = PNTS_MODE.COLOR,
            shape = PNTS_SHAPE.CIRCLE,
            sizeMode = PNTS_SIZE_MODE.ATTENUATED,
            minAttenuatedSize = 3,
            maxAttenuatedSize = 10,
            gradient: gradientOptions,
            gamma = 1.0,
            scale = 0.05 * 0.5 / Math.tan(1.0 / 2.0),
            ambientBoost = 0.0,
            ...materialOptions
        } = options;

        const gradients: Record<string, Gradient> = {
            ...gradientOptions,
            ...(Gradients as unknown as Record<string, Gradient>),
        };
        const gradient = Object.values(gradients)[0];

        const shaderOptions: THREE.ShaderMaterialParameters & { sizeAttenuation?: boolean } = {
            ...materialOptions,
        };
        // Setting it during `super()` would read uniforms that don't exist
        // yet. It has always been ignored here: use `sizeMode` instead.
        delete shaderOptions.sizeAttenuation;

        super({
            ...shaderOptions,
            fog: true,
            transparent: true,
            precision: 'highp',
            vertexColors: true,
        });
        if (__DEBUG__) { this.name = 'PointsMaterial'; }

        const libUniforms = THREE.UniformsUtils.merge([
            // THREE.PointsMaterial uniforms
            THREE.UniformsLib.points,
            THREE.UniformsLib.fog,
        ]) as Pick<PointsMaterialUniforms, LibUniformName>;

        this.uniforms = {
            ...libUniforms,
            size: new THREE.Uniform(size),
            opacity: new THREE.Uniform(this.opacity),
            mode: new THREE.Uniform(mode),
            shape: new THREE.Uniform(shape),
            picking: new THREE.Uniform(false),
            intensityRange: new THREE.Uniform(intensityRange),
            elevationRange: new THREE.Uniform(elevationRange),
            angleRange: new THREE.Uniform(angleRange),
            sizeMode: new THREE.Uniform(sizeMode),
            scale: new THREE.Uniform(scale),
            minAttenuatedSize: new THREE.Uniform(minAttenuatedSize),
            maxAttenuatedSize: new THREE.Uniform(maxAttenuatedSize),
            gamma: new THREE.Uniform(gamma),
            ambientBoost: new THREE.Uniform(ambientBoost),

            nodeSpacing: new THREE.Uniform(1.0),
            nodeSize: new THREE.Uniform(new THREE.Vector3()),
            nodeStartOffset: new THREE.Uniform(0.0),
            nodeBBoxMin: new THREE.Uniform(new THREE.Vector3()),

            // LUT to apply the classification colors
            classificationTexture: new THREE.Uniform(createLUTTexture(256, THREE.RGBAFormat, 4)),
            // LUT to apply the other discrete values colors
            discreteTexture: new THREE.Uniform(createLUTTexture(256, THREE.RGBAFormat, 4)),
            // LUT to apply the classification visibility
            visibilityTexture: new THREE.Uniform(createLUTTexture(256, THREE.RedFormat, 1)),
            visibleNodes: new THREE.Uniform(createLUTTexture(2048, THREE.RGBAFormat, 4)),
            // Gradient texture for continuous values
            gradientTexture: new THREE.Uniform(generateGradientTexture(gradient)),
        };

        // `opacity` is a field of THREE.Material and thus cannot be overridden
        // by an accessor: alias it to its uniform at runtime instead.
        Object.defineProperty(this, 'opacity', {
            get: () => this.uniforms.opacity.value,
            set: (value: number) => { this.uniforms.opacity.value = value; },
        });

        this.vertexShader = PointsVS;
        this.fragmentShader = PointsFS;

        this.gradients = gradients;

        CommonMaterial.setDefineMapping(this, 'PNTS_MODE', PNTS_MODE);
        CommonMaterial.setDefineMapping(this, 'PNTS_SHAPE', PNTS_SHAPE);
        CommonMaterial.setDefineMapping(this, 'PNTS_SIZE_MODE', PNTS_SIZE_MODE);

        // Classification and other discrete values scheme
        this.classificationScheme = classificationScheme;
        this.discreteScheme = discreteScheme;

        // Update classification and discrete Texture
        this.recomputeClassification();
        this.recomputeDiscreteTexture();
        this.recomputeVisibilityTexture();

        if (__DEBUG__) {
            this.defines.DEBUG = 1;
        }
    }

    /**
     * Copy the parameters from the passed material into this material.
     * @param source - The material to copy from.
     * @returns This material.
     */
    override copy(source: THREE.PointsMaterial | PointsMaterial): this {
        if ('isShaderMaterial' in source) {
            // Uniforms (thus size, sizeMode, color...) are cloned by
            // THREE.ShaderMaterial.copy.
            super.copy(source);
            this.classificationScheme = source.classificationScheme;
            this.discreteScheme = source.discreteScheme;
            this.gradients = source.gradients;
        } else {
            THREE.Material.prototype.copy.call(this, source);
            this.color.copy(source.color);
            this.size = source.size;
            this.sizeAttenuation = source.sizeAttenuation;
            this.fog = source.fog;
        }

        // Share textures instead of the clones made by cloneUniforms
        this.map = source.map;
        this.alphaMap = source.alphaMap;

        return this;
    }

    get color(): THREE.Color {
        return this.uniforms.diffuse.value;
    }

    set color(color: THREE.Color) {
        this.uniforms.diffuse.value.copy(color);
    }

    get map(): THREE.Texture | null {
        return this.uniforms.map.value;
    }

    set map(map: THREE.Texture | null) {
        this.uniforms.map.value = map;
        if (!map) { return; }

        if (map.matrixAutoUpdate) {
            map.updateMatrix();
        }

        this.uniforms.uvTransform.value.copy(map.matrix);
    }

    get alphaMap(): THREE.Texture | null {
        return this.uniforms.alphaMap.value;
    }

    set alphaMap(map: THREE.Texture | null) {
        this.uniforms.alphaMap.value = map;
        if (!map) { return; }

        if (map.matrixAutoUpdate) {
            map.updateMatrix();
        }

        this.uniforms.alphaMapTransform.value.copy(map.matrix);
    }

    /** @returns Point size. */
    get size(): number {
        return this.uniforms.size.value;
    }

    set size(size: number) {
        this.uniforms.size.value = size;
    }

    get sizeAttenuation(): boolean {
        return this.sizeMode !== PNTS_SIZE_MODE.VALUE;
    }

    set sizeAttenuation(value: boolean) {
        this.sizeMode = value ?
            PNTS_SIZE_MODE.ATTENUATED :
            PNTS_SIZE_MODE.VALUE;
    }

    /** @returns Display mode. */
    get mode(): PntsMode {
        return this.uniforms.mode.value;
    }

    set mode(mode: PntsMode) {
        this.uniforms.mode.value = mode;
    }

    /** @returns Rendered points shape. */
    get shape(): PntsShape {
        return this.uniforms.shape.value;
    }

    set shape(shape: PntsShape) {
        this.uniforms.shape.value = shape;
    }

    get picking(): boolean {
        return this.uniforms.picking.value;
    }

    set picking(picking: boolean) {
        this.uniforms.picking.value = picking;
    }

    /** @returns Intensity range. */
    get intensityRange(): THREE.Vector2 {
        return this.uniforms.intensityRange.value;
    }

    set intensityRange(range: THREE.Vector2) {
        this.uniforms.intensityRange.value = range;
    }

    /** @returns Elevation range. */
    get elevationRange(): THREE.Vector2 {
        return this.uniforms.elevationRange.value;
    }

    set elevationRange(range: THREE.Vector2) {
        this.uniforms.elevationRange.value = range;
    }

    /** @returns Scan angle range. */
    get angleRange(): THREE.Vector2 {
        return this.uniforms.angleRange.value;
    }

    set angleRange(range: THREE.Vector2) {
        this.uniforms.angleRange.value = range;
    }

    /** @returns Point cloud size mode. */
    get sizeMode(): PntsSizeMode {
        return this.uniforms.sizeMode.value;
    }

    set sizeMode(sizeMode: PntsSizeMode) {
        this.uniforms.sizeMode.value = sizeMode;
    }

    /** @returns Scale used by 'ATTENUATED' size mode. */
    get scale(): number {
        return this.uniforms.scale.value;
    }

    set scale(scale: number) {
        this.uniforms.scale.value = scale;
    }

    /** @returns Minimum scale used by 'ATTENUATED' size mode. */
    get minAttenuatedSize(): number {
        return this.uniforms.minAttenuatedSize.value;
    }

    set minAttenuatedSize(size: number) {
        this.uniforms.minAttenuatedSize.value = size;
    }

    /** @returns Maximum scale used by 'ATTENUATED' size mode. */
    get maxAttenuatedSize(): number {
        return this.uniforms.maxAttenuatedSize.value;
    }

    set maxAttenuatedSize(size: number) {
        this.uniforms.maxAttenuatedSize.value = size;
    }

    get gamma(): number {
        return this.uniforms.gamma.value;
    }

    set gamma(gamma: number) {
        this.uniforms.gamma.value = gamma;
    }

    get ambientBoost(): number {
        return this.uniforms.ambientBoost.value;
    }

    set ambientBoost(ambientBoost: number) {
        this.uniforms.ambientBoost.value = ambientBoost;
    }

    get nodeSpacing(): number {
        return this.uniforms.nodeSpacing.value;
    }

    set nodeSpacing(spacing: number) {
        this.uniforms.nodeSpacing.value = spacing;
    }

    get nodeSize(): THREE.Vector3 {
        return this.uniforms.nodeSize.value;
    }

    set nodeSize(size: THREE.Vector3) {
        this.uniforms.nodeSize.value = size;
    }

    get nodeStartOffset(): number {
        return this.uniforms.nodeStartOffset.value;
    }

    set nodeStartOffset(offset: number) {
        this.uniforms.nodeStartOffset.value = offset;
    }

    get nodeBBoxMin(): THREE.Vector3 {
        return this.uniforms.nodeBBoxMin.value;
    }

    set nodeBBoxMin(min: THREE.Vector3) {
        this.uniforms.nodeBBoxMin.value = min;
    }

    get classificationTexture(): THREE.DataTexture {
        return this.uniforms.classificationTexture.value;
    }

    set classificationTexture(texture: THREE.DataTexture) {
        this.uniforms.classificationTexture.value = texture;
    }

    get discreteTexture(): THREE.DataTexture {
        return this.uniforms.discreteTexture.value;
    }

    set discreteTexture(texture: THREE.DataTexture) {
        this.uniforms.discreteTexture.value = texture;
    }

    get visibilityTexture(): THREE.DataTexture {
        return this.uniforms.visibilityTexture.value;
    }

    set visibilityTexture(texture: THREE.DataTexture) {
        this.uniforms.visibilityTexture.value = texture;
    }

    get visibleNodes(): THREE.DataTexture {
        return this.uniforms.visibleNodes.value;
    }

    set visibleNodes(texture: THREE.DataTexture) {
        this.uniforms.visibleNodes.value = texture;
    }

    /** @returns The texture generated from the chosen gradient. */
    get gradientTexture(): THREE.CanvasTexture {
        return this.uniforms.gradientTexture.value;
    }

    set gradientTexture(texture: THREE.CanvasTexture) {
        this.uniforms.gradientTexture.value = texture;
    }

    /**
     * Sets the gradient to use for display, regenerating `gradientTexture`.
     * @param name - The name of a gradient in `gradients`.
     */
    setGradient(name: string): void {
        this.gradientTexture = generateGradientTexture(this.gradients[name]);
    }

    recomputeClassification() {
        recomputeTexture(this.classificationScheme, this.classificationTexture, 256);
        this.dispatchPropertyChanged();
    }

    recomputeDiscreteTexture() {
        recomputeTexture(this.discreteScheme, this.discreteTexture);
        this.dispatchPropertyChanged();
    }

    recomputeVisibilityTexture() {
        const texture = this.visibilityTexture;
        const scheme = this.classificationScheme;

        const data = texture.image.data as Uint8Array;
        const width = texture.image.width;

        texture.userData.transparent = false;
        for (let i = 0; i < width; i++) {
            let visible;

            if (scheme[i]) {
                visible  = scheme[i].visible;
            } else if (scheme.DEFAULT) {
                visible  = scheme.DEFAULT.visible;
            } else {
                visible = true;
            }

            data[i] = visible ? 255 : 0;

            if (!visible) {
                texture.userData.transparent = true;
            }
        }
        texture.needsUpdate = true;

        this.dispatchPropertyChanged();
    }

    enablePicking(picking: boolean) {
        this.picking = picking;
        this.blending = picking ? THREE.NoBlending : THREE.NormalBlending;
    }

    private dispatchPropertyChanged() {
        (this as THREE.EventDispatcher<{
            material_property_changed: { target: PointsMaterialUniforms };
        }>).dispatchEvent({
            type: 'material_property_changed',
            target: this.uniforms,
        });
    }
}

export default PointsMaterial;
