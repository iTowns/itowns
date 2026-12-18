import * as THREE from 'three';
import TinyQueue from 'tinyqueue';
import GeometryLayer from 'Layer/GeometryLayer';
import PointsMaterial, { PNTS_MODE, PNTS_SIZE_MODE } from 'Renderer/PointsMaterial';
import Picking from 'Core/Picking';
import { computeVisibilityTextureData } from 'Utils/PointCloudUtils';

import type PointCloudNode from 'Core/PointCloudNode';
import type Source from 'Source/Source';

const point = new THREE.Vector3();

export interface PointCloudSource extends Source {
    /** The minimal value for elevation (read from the metadata). */
    zmin: number;
    /** The maximal value for elevation (read from the metadata). */
    zmax: number;
}

export interface PointCloudLayerParameters {
    /**
     * Description and options of the source.
     * @see {@link Layer}.
     */
    source: PointCloudSource;
    object3d?: THREE.Group;
    group?: THREE.Group;
    octreeDepthLimit?: number;
    pointBudget?: number;
    pointSize?: number;
    sseThreshold?: number;
    /**
     * The minimal intensity of the layer. Changing this value will affect the
     * material, if it has the corresponding uniform. The value is normalized
     * between 0 and 1.
     */
    minIntensityRange?: number;
    /**
     * The maximal intensity of the layer. Changing this value will affect the
     * material, if it has the corresponding uniform. The value is normalized
     * between 0 and 1.
     */
    maxIntensityRange?: number;
    /**
     * Min value for the elevation range (default value taken from the
     * source.metadata).
     */
    minElevationRange?: number;
    /**
     * Max value for the elevation range (default value taken from the
     * source.metadata).
     */
    maxElevationRange?: number;
    minAngleRange?: number;
    maxAngleRange?: number;
    /**
     * The material used to display the points. In the adaptive size mode, the
     * layer sets its `onBeforeRender` callback, so it must not be shared
     * between layers.
     */
    material?: THREE.Material;
    /**
     * The displaying mode of the points. Values are specified in
     * `PointsMaterial`.
     */
    mode?: number;
}

interface Context {
    camera: {
        camera3D: THREE.PerspectiveCamera;
        preSSE: number;
        width: number;
        height: number;
        isBox3Visible: (bbox: THREE.Box3, matrixWorld: THREE.Matrix4) => boolean;
    };
    scheduler: {
        execute: (command: {
            layer: PointCloudLayer;
            requester: PointCloudNode;
            view: object;
            priority: number;
            redraw: boolean;
            earlyDropFunction?: (cmd: { requester: PointCloudNode }) => boolean;
        }) => Promise<THREE.Points>;
    };
    view: {
        notifyChange: (elt: PointCloudLayer) => void;
    };
}

function computeSSEPerspective(
    context: Context,
    pointSize: number,
    pointSpacing: number,
    distance: number,
) {
    if (distance <= 0) {
        return Infinity;
    }
    // Estimate the onscreen distance between 2 points
    const onScreenSpacing = context.camera.preSSE * pointSpacing / distance;
    // [  P1  ]--------------[   P2   ]
    //     <--------------------->      = pointSpacing (in world coordinates)
    //                                  ~ onScreenSpacing (in pixels)
    // <------>                         = pointSize (in pixels)
    return Math.max(0.0, onScreenSpacing - pointSize);
}

function computeSSEOrthographic(
    context: Context,
    pointSize: number,
    pointSpacing: number,
) {
    // Given an identity view matrix, project pointSpacing from world space to
    // clip space. v' = vVP = vP
    const v = new THREE.Vector4(pointSpacing);
    v.applyMatrix4(context.camera.camera3D.projectionMatrix);

    // We map v' to the screen space and calculate the distance to the origin.
    const dx = v.x * 0.5 * context.camera.width;
    const dy = v.y * 0.5 * context.camera.height;
    const distance = Math.sqrt(dx * dx + dy * dy);

    return Math.max(0.0, distance - pointSize);
}

function computeScreenSpaceError(
    context: Context,
    pointSize: number,
    pointSpacing: number,
    distance: number,
) {
    if (context.camera.camera3D instanceof THREE.OrthographicCamera) {
        return computeSSEOrthographic(context, pointSize, pointSpacing);
    }

    return computeSSEPerspective(context, pointSize, pointSpacing, distance);
}


function changeIntensityRange(layer: PointCloudLayer) {
    // @ts-expect-error PointsMaterial is not typed yet
    layer.material.intensityRange?.set(layer.minIntensityRange, layer.maxIntensityRange);
}

function changeElevationRange(layer: PointCloudLayer) {
    // @ts-expect-error PointsMaterial is not typed yet
    layer.material.elevationRange?.set(layer.minElevationRange, layer.maxElevationRange);
}

function changeAngleRange(layer: PointCloudLayer) {
    // @ts-expect-error PointsMaterial is not typed yet
    layer.material.angleRange?.set(layer.minAngleRange, layer.maxAngleRange);
}
/**
 * @category Layer
 */

abstract class PointCloudLayer<S extends PointCloudSource = PointCloudSource>
    extends GeometryLayer {
    /**
     * Read-only flag to assert that a given object is of type PointCloudLayer.
     * Used internally for optimisation.
     */
    readonly isPointCloudLayer: true;

    /** Used internally for scheduling tasks. */
    readonly protocol: 'pointcloud';

    // @ts-expect-error Source is not typed yet
    source: S;

    /**
     * Container group for the points.
     * Add this to the three.js scene in order to render it.
     */
    readonly group: THREE.Group;

    /**
     * Container group for the oriented points bounding boxes.
     * Add this to the three.js scene in order to render it.
     */
    readonly obbes: THREE.Group;

    /**
     * Maximum depth to which points will be loaded and rendered.
     * Setting it to 1 will only render the root node.
     * Default to `Infinity`.
     */
    octreeDepthLimit: number;

    /**
     * Maximum number of points to display at the same time.
     * Defaults to 2 millions points.
     */
    pointBudget: number;

    /**
     * Size of the points (in pixels) rendered on the screen.
     * In attenuated point size mode, this value is used as basis for the
     * attenuation.
     * Defaults to 2 pixels.
     */
    pointSize: number;

    /**
     * Screen space error (in pixels) to target when updating the geometry.
     * Points below this threshold will not rendered.
     * Defaults to 2 pixels.
     */
    sseThreshold: number;

    /** Minimal intensity value of the layer. */
    minIntensityRange!: number;
    /** Maximal intensity value of the layer. */
    maxIntensityRange!: number;
    /** Minimal elevation value of the layer. */
    minElevationRange!: number;
    /** Maximal elevation value of the layer. */
    maxElevationRange!: number;
    /** Minimal angle value of the layer. */
    minAngleRange!: number;
    /** Maximal angle value of the layer. */
    maxAngleRange!: number;

    /** Number of points displayed in the last update. */
    displayedCount: number;

    /** Root node of the point cloud tree. */
    root: PointCloudNode | undefined;

    /**
     * The material to use to display the points of the cloud.
     * Be default it is a new `PointsMaterial`.
     * In the adaptive size mode, the layer sets the `onBeforeRender` callback
     * of this material, so it must not be shared with another layer.
     */
    material: THREE.PointsMaterial;

    private _candidateNodes: TinyQueue<PointCloudNode>;
    private _visibleNodes = new Set<PointCloudNode>();
    private _visibilityTextureNeedsUpdate = true;
    private _visibilityTextureData: { data: Uint8Array; nodeToIndex: Map<PointCloudNode, number> } | undefined;
    // Material on which the adaptive size hook is currently set, if any
    private _adaptiveSizeMaterial: THREE.ShaderMaterial | undefined;
    private _visibleNodesOverflowWarned = false;

    /**
     * Constructs a new instance of point cloud layer.
     * Constructs a new instance of a Point Cloud Layer. This should not be used
     * directly, but rather implemented using `extends`.
     *
     * @param id - The id of the layer, that should be unique. It is
     * not mandatory, but an error will be emitted if this layer is added a
     * {@link View} that already has a layer going by that id.
     * @param config - Optional configuration, all elements in it
     * will be merged as is in the layer. For example, if the configuration
     * contains three elements `name, protocol, extent`, these elements will be
     * available using `layer.name` or something else depending on the property
     * name. See the list of properties to know which one can be specified.
     */
    constructor(id: string, config: PointCloudLayerParameters) {
        const {
            object3d = new THREE.Group(),
            group = new THREE.Group(),
            octreeDepthLimit = -1,
            pointBudget = 2000000,
            pointSize = 2,
            sseThreshold = 2,
            minIntensityRange = 1,
            maxIntensityRange = 65536,
            minElevationRange,
            maxElevationRange,
            minAngleRange = -90,
            maxAngleRange = 90,
            material = {},
            mode = PNTS_MODE.COLOR,
            ...geometryLayerConfig
        } = config;

        super(id, object3d, geometryLayerConfig);

        this.isPointCloudLayer = true;
        this.protocol = 'pointcloud';

        this.group = group;
        this.group.name = 'points';
        this.object3d.add(this.group);

        this.obbes = new THREE.Group();
        this.obbes.name = 'obbes';
        this.obbes.visible = false;
        this.object3d.add(this.obbes);

        this.group.updateMatrixWorld();

        this.octreeDepthLimit = octreeDepthLimit;
        this.pointBudget = pointBudget;
        this.pointSize = pointSize;
        this.sseThreshold = sseThreshold;

        this.defineLayerProperty('minIntensityRange', minIntensityRange, changeIntensityRange);
        this.defineLayerProperty('maxIntensityRange', maxIntensityRange, changeIntensityRange);
        this.defineLayerProperty('minElevationRange', minElevationRange, changeElevationRange);
        this.defineLayerProperty('maxElevationRange', maxElevationRange, changeElevationRange);
        this.defineLayerProperty('minAngleRange', minAngleRange, changeAngleRange);
        this.defineLayerProperty('maxAngleRange', maxAngleRange, changeAngleRange);

        // @ts-expect-error PointsMaterial is not typed yet
        this.material = material;
        if (!this.material.isMaterial) {
            // @ts-expect-error PointsMaterial is not typed yet
            this.material.intensityRange =
                new THREE.Vector2(this.minIntensityRange, this.maxIntensityRange);
            // @ts-expect-error PointsMaterial is not typed yet
            this.material.elevationRange =
                new THREE.Vector2(this.minElevationRange, this.maxElevationRange);
            // @ts-expect-error PointsMaterial is not typed yet
            this.material.angleRange = new THREE.Vector2(this.minAngleRange, this.maxAngleRange);
            // @ts-expect-error PointsMaterial is not typed yet
            this.material = new PointsMaterial(this.material);
        }

        // @ts-expect-error PointsMaterial is not typed yet
        this.material.mode = mode || PNTS_MODE.COLOR;

        this.root = undefined;

        this.displayedCount = 0;

        this._candidateNodes = new TinyQueue<PointCloudNode>([], (a, b) => b.sse - a.sse);
    }

    setElevationRange() {
        this.minElevationRange = this.minElevationRange ?? this.source.zmin;
        this.maxElevationRange = this.maxElevationRange ?? this.source.zmax;
    }

    setNodeVisible(node: PointCloudNode, visible: boolean) {
        this.dispatchEvent({
            type: 'node-visibility-change',
            tile: node,
            visible,
        });
        node.visible = visible;
        if (visible) {
            node.notVisibleSince = undefined;
        } else {
            node.notVisibleSince = Date.now();
            node.sse = -1;
            if (node.obj) { node.obj.visible = false; }
        }
        this._visibilityTextureNeedsUpdate = true;
    }

    preUpdate(context: Context) {
        this._candidateNodes = new TinyQueue<PointCloudNode>([], (a, b) => b.sse - a.sse);

        // See https://cesiumjs.org/hosted-apps/massiveworlds/downloads/Ring/WorldScaleTerrainRendering.pptx
        // slide 17
        context.camera.preSSE =
            context.camera.height /
            (2 * Math.tan(THREE.MathUtils.degToRad(context.camera.camera3D.fov) * 0.5));

        if (this.material) {
            this.material.visible = this.visible;
            this.material.opacity = this.opacity;
            this.material.size = this.pointSize;
            // @ts-expect-error PointsMaterial is not typed yet
            this.material.scale = context.camera.preSSE;
            // @ts-expect-error PointsMaterial is not typed yet
            if (this.material.updateUniforms) {
                // @ts-expect-error PointsMaterial is not typed yet
                this.material.updateUniforms();
            }
        }

        // Start updating from hierarchy root
        return [this.root];
    }

    /**
     * Load the data of a node.
     * Send a promise to get the data (if not already sent)
     * and add the result to the node when resolve.
     * Check the visiblility of children to see if the need to be updated
     * as well.
     *
     * @param elt - The element (node) to load data.
     * @param context - The context.
     * @param layer - The layer on wich the node is attach.
     *
     * @returns The child nodes to update or [].
     */
    loadData(
        elt: PointCloudNode, context: Context, layer: this,
    ): void {
        // only load geometry if this elements has points
        if (elt.numPoints !== 0) {
            if (!elt.obj && !elt.promise) {
                elt.promise = context.scheduler.execute({
                    layer,
                    requester: elt,
                    view: context.view,
                    priority: elt.sse,
                    redraw: true,
                    earlyDropFunction: cmd => !cmd.requester.visible || !this.visible,
                }).then((pts: THREE.Points) => {
                    elt.obj = pts;
                    elt.obj.visible = false;
                    // voxelOBB is used by the adaptive point size shader: it must be in the same local frame as the points
                    elt.voxelOBB.projOBB(elt.source.crs, this.crs);

                    if (!elt.visible) {
                        elt.notVisibleSince = Date.now();
                    }

                    // make sure to add it here, otherwise it might never
                    // be added nor cleaned
                    this.group.add(elt.obj);
                    elt.obj.updateMatrixWorld(true);
                    elt.obj.matrixWorldInverse = elt.obj.matrixWorld.clone().invert();
                    context.view.notifyChange(this);
                    this.dispatchEvent({ type: 'load-model', scene: pts, tile: elt });
                }).catch((err: { isCancelledCommandException: boolean }) => {
                    this.dispatchEvent({ type: 'load-error', tile: elt, error: err });
                    if (!err.isCancelledCommandException) {
                        return err;
                    }
                }).finally(() => {
                    elt.promise = null;
                });
            }
        }
    }

    /**
     * Check if the node need to be rendered. In that case it call the
     * node.loadData() on it.
     *
     * @param context - The context.
     * @param layer - The layer on wich the node is attach.
     * @param root - The element (node) to render.
     *
     * @returns The child nodes to update or [] if there is none.
     */
    update(context: Context, layer: this, root: PointCloudNode): PointCloudNode[] {
        const rootWithWeight = { node: root, weight: Infinity };
        const queue = new TinyQueue([rootWithWeight], (a, b) => b.weight - a.weight);
        let numVisiblePoints = 0;
        while (queue.length > 0 && numVisiblePoints < this.pointBudget) {
            const { node } = queue.pop() as { node: PointCloudNode };
            // get object on which to measure distance
            let bbox;
            let object3d;
            if (node.obj) {
                object3d = node.obj;
                bbox = object3d.geometry.boundingBox as THREE.Box3;
            } else {
                object3d = node.clampOBB;
                bbox = object3d.box3D;
                if (!object3d.parent) {
                    object3d.projOBB(node.source.crs, this.crs);
                    this.obbes.add(object3d);
                    object3d.updateMatrixWorld(true);
                }
            }

            if (this.octreeDepthLimit >= 0 && this.octreeDepthLimit < node.depth) {
                continue;
            }

            const visible = context.camera.isBox3Visible(bbox, object3d.matrixWorld);

            if (!visible) {
                continue;
            }

            numVisiblePoints += node.numPoints;

            point.copy(context.camera.camera3D.position)
                .applyMatrix4(object3d.matrixWorldInverse as THREE.Matrix4);

            const distanceToCamera = bbox.distanceToPoint(point);

            node.sse = computeScreenSpaceError(
                context,
                layer.pointSize,
                node.pointSpacing,
                Math.max(0.001, distanceToCamera), // to avoid Infinity but keeping a priority between nodes of differents depth
            );

            node.visible = visible;
            node.notVisibleSince = undefined;
            this._candidateNodes.push(node);
            this.loadData(node, context, layer);

            if (node.children && node.children.length) {
                if (node.sse >= this.sseThreshold) {
                    for (const child of node.children) {
                        queue.push({ node: child, weight: node.sse });
                    }
                }
            }
        }

        return [];
    }

    postUpdate() {
        // TODO: Need to only change group meshes here + visibility event
        const visibleLastUpdate = this._visibleNodes;
        this._visibleNodes = new Set();
        this.displayedCount = 0;

        while (this._candidateNodes.length > 0) {
            const node = this._candidateNodes.pop() as PointCloudNode;
            this.displayedCount += node.numPoints;
            this._visibleNodes.add(node);
            node.visible = true;
            if (node.obj) { node.obj.visible = true; }
            if (!visibleLastUpdate.has(node)) {
                this.setNodeVisible(node, true);
            }
        }

        // Set symmetric difference between visible nodes from last
        // update and current update. Unfortunatelly the standard operation
        // is only available on browsers baseline since june 2024.
        for (const n of visibleLastUpdate) {
            if (!this._visibleNodes.has(n)) {
                this.setNodeVisible(n, false);
            }
        }

        // Garbage-collect geometry of invisible nodes that have been hidden for
        // more than 10 seconds
        const now = Date.now();
        for (let i = this.group.children.length - 1; i >= 0; i--) {
            const obj = this.group.children[i] as THREE.Points;
            const node = obj.userData.node as PointCloudNode;
            if (node.notVisibleSince && (now - node.notVisibleSince > 10000)) {
                this.group.remove(obj);
                obj.geometry.dispose();
                node.obj = undefined;
                this.dispatchEvent({ type: 'dispose-model', scene: obj, tile: obj.userData.node });
            }
        }

        // @ts-expect-error PointsMaterial is not typed yet
        const adaptiveSize = this.material.sizeMode === PNTS_SIZE_MODE.ADAPTIVE;
        const adaptiveSizeMaterial = adaptiveSize ? this.material as unknown as THREE.ShaderMaterial : undefined;
        if (adaptiveSizeMaterial !== this._adaptiveSizeMaterial) {
            this.setAdaptiveSizeMaterial(adaptiveSizeMaterial);
        }

        if (this.root && this._adaptiveSizeMaterial && this._visibilityTextureNeedsUpdate) {
            const vnt = this._adaptiveSizeMaterial.uniforms.visibleNodes.value as THREE.DataTexture;
            const data = vnt.image.data as Uint8Array;
            // The last texel is kept empty: nodes missing from the texture
            // point to it, which yields the lowest level of detail.
            const maxNodes = vnt.image.width - 1;
            if (this._visibleNodes.size > maxNodes && !this._visibleNodesOverflowWarned) {
                console.warn(`PointCloudLayer ${this.id}: more than ${maxNodes} visible nodes, `
                    + 'the adaptive point size of the deepest ones will not be accurate.');
                this._visibleNodesOverflowWarned = true;
            }
            this._visibilityTextureData =
                computeVisibilityTextureData(this.root, this._visibleNodes, maxNodes);
            this._visibilityTextureNeedsUpdate = false;

            data.fill(0);
            data.set(this._visibilityTextureData.data);
            vnt.needsUpdate = true;
        }
        this.dispatchEvent({ type: 'post-update' });
    }

    // The adaptive size mode needs per-node uniforms and a visibility texture.
    // The material hook that feeds them is only set while this mode is active,
    // and removed when switching to another mode or replacing the material.
    private setAdaptiveSizeMaterial(material: THREE.ShaderMaterial | undefined) {
        if (this._adaptiveSizeMaterial) {
            this._adaptiveSizeMaterial.onBeforeRender = THREE.Material.prototype.onBeforeRender;
        }
        if (material) {
            material.onBeforeRender = this.adaptiveSizeBeforeRender;
        }
        this._adaptiveSizeMaterial = material;
        this._visibilityTextureNeedsUpdate = true;
        this._visibilityTextureData = undefined;
    }

    // Per-node uniforms of the adaptive size mode are set right before each
    // draw call since all nodes share the same material. Only the offset of
    // the node in the visibility texture changes between frames.
    private adaptiveSizeBeforeRender = (
        _renderer: THREE.WebGLRenderer,
        _scene: THREE.Scene,
        _camera: THREE.Camera,
        _geometry: THREE.BufferGeometry,
        object: THREE.Object3D,
    ) => {
        const node = object.userData.node as PointCloudNode | undefined;
        const material = this._adaptiveSizeMaterial;
        if (!node || !material) { return; }

        const uniforms = material.uniforms;
        // Nodes missing from the visibility texture (e.g. when it overflows)
        // point to its last texel, which is always empty.
        uniforms.nodeStartOffset.value = this._visibilityTextureData?.nodeToIndex.get(node)
            ?? uniforms.visibleNodes.value.image.width - 1;
        // Use box3D (projected in the local geometry coordinate frame) for
        // nodeSize and bboxMin, because the vertex shader positions are
        // expressed in that same local frame after CRS reprojection and
        // quaternion rotation applied by the parsers.
        const box = node.voxelOBB.box3D;
        box.getSize(uniforms.nodeSize.value);
        uniforms.nodeSpacing.value = node.pointSpacing;
        uniforms.nodeBBoxMin.value.copy(box.min);
        material.uniformsNeedUpdate = true;
    };

    // @ts-expect-error Layer and Picking are not typed yet
    pickObjectsAt(view, mouse, radius, target = []) {
        return Picking.pickPointsAt(view, mouse, radius, this, target);
    }

    // @ts-expect-error Layer is not typed yet
    getObjectToUpdateForAttachedLayers(meta) {
        if (meta.obj) {
            const p = meta.parent;
            if (p && p.obj) {
                return {
                    elements: [meta.obj],
                    parent: p.obj,
                };
            } else {
                return {
                    elements: [meta.obj],
                };
            }
        }
    }
}

export default PointCloudLayer;
