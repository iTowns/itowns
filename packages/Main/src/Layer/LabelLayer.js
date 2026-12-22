import * as THREE from 'three';
import LayerUpdateState from 'Layer/LayerUpdateState';
import ObjectRemovalHelper from 'Process/ObjectRemovalHelper';
import GeometryLayer from 'Layer/GeometryLayer';
import { Coordinates, Extent } from '@itowns/geographic';
import Style, { readExpression, StyleContext } from 'Core/Style';
import { ScreenGrid } from 'Renderer/Label2DRenderer';
import DEMUtils from 'Utils/DEMUtils';

/**
 * @import { FeatureCollection } from 'Core/Feature'
 */

const context = new StyleContext();

const coord = new Coordinates('EPSG:4326', 0, 0, 0);

const _extent = new Extent('EPSG:4326', 0, 0, 0, 0);

const nodeDimensions = new THREE.Vector2();
const westNorthNode = new THREE.Vector2();
const labelPosition = new THREE.Vector2();

/**
 * LabelsNode is node of tree data structure for LabelLayer.
 * It holds the labels of one tile. The layer decides when they are shown,
 * hidden or released; each renderer's subclass decides how.
 *
 */
export class LabelsNode extends THREE.Group {
    constructor(node) {
        super();
        // attached node parent
        this.nodeParent = node;
        // When this is set, it calculates the position in that frame and resets this property to false.
        this.needsUpdate = true;
        // DEMUtils read method used to clamp the labels to the terrain
        this.readZ = DEMUtils.FAST_READ_Z;
    }

    // called once the tile's labels are read, before they are added
    initialize() {}

    // add node label: the base sets what all labels need, subclasses store the label
    addLabel(label) {
        // add horizon culling point if it's necessary
        // the horizon culling is applied to nodes that trace the horizon which
        // corresponds to the low zoom node, that's why the culling is done for a zoom lower than 4.
        if (this.nodeParent.layer.isGlobeLayer && this.nodeParent.level < 4) {
            label.horizonCullingPoint = new THREE.Vector3();
        }
    }

    // remove node label
    removeLabel() {
        throw new Error('In extended LabelsNode, you have to implement the method removeLabel!');
    }

    // called once the tile's labels are added and filtered, if there is at least one
    onLabelsLoaded() {}

    // frees a label read for this tile, when the tile was removed before the label was added
    discardLabel() {}

    // shows the tile's labels: their parent tile shows none
    show() {
        throw new Error('In extended LabelsNode, you have to implement the method show!');
    }

    // hides the tile's labels
    hide() {
        throw new Error('In extended LabelsNode, you have to implement the method hide!');
    }

    // releases the tile's labels, when the tile is removed
    dispose() {
        throw new Error('In extended LabelsNode, you have to implement the method dispose!');
    }

    // update position if it's necessary
    updatePosition(label) {
        if (this.needsUpdate) {
            // update elevation from elevation layer.
            if (this.needsAltitude) {
                label.updateElevationFromLayer(this.nodeParent.layer, [this.nodeParent], this.readZ);
            }

            // update elevation label
            label.update3dPosition(this.nodeParent.layer.crs);

            // update horizon culling
            label.updateHorizonCullingPoint();
        }
    }

    // return labels count
    count() {
        throw new Error('In extended LabelsNode, you have to implement the method count!');
    }

    get labels() {
        throw new Error('In extended LabelsNode, you have to implement the getter labels!');
    }
}

/**
 * The base of the layers handling a bunch of `Label`: it reads the labels of
 * each tile and decides when they are shown. It draws nothing:
 * {@link DomLabelLayer} draws them as DOM elements, {@link GpuLabelLayer} as GPU
 * instanced text. These layers can be created on their own,
 * but it is better to use the option `addLabelLayer` on another `Layer` to let
 * it work with it (see the `vector_tile_raster_2d` example). Supported for Points features, not yet
 * for Lines and Polygons features.
 *
 * `itowns.LabelLayer` is {@link DomLabelLayer}, kept for compatibility.
 *
 * @property {boolean} isLabelLayer - Used to checkout whether this layer is a
 * LabelLayer.  Default is true. You should not change this, as it is used
 * internally for optimisation.
 * @category Layer
 */
class LabelLayer extends GeometryLayer {
    #filterGrid = new ScreenGrid();
    /**
     * @extends Layer
     *
     * @param {string} id - The id of the layer, that should be unique. It is
     * not mandatory, but an error will be emitted if this layer is added a
     * {@link View} that already has a layer going by that id.
     * @param {object} [config] - Optional configuration, all elements in it
     * will be merged as is in the layer. For example, if the configuration
     * contains three elements `name, protocol, extent`, these elements will be
     * available using `layer.name` or something else depending on the property
     * name.
     * @param {boolean} [config.performance=true] - remove labels that have no chance of being visible.
     * if the `config.performance` is set to true then the performance is improved
     * proportional to the amount of unnecessary labels that are removed.
     * Indeed, even in the best case, labels will never be displayed. By example, if there's many labels.
     * We advise you to not use this option if your data is optimized.
     * @param {HTMLElement|Function} config.domElement - An HTML domElement.
     * If set, all `Label` displayed within the current instance `LabelLayer`
     * will be this domElement.
     *
     * It can be set to a method. The single parameter of this method gives the
     * properties of each feature on which a `Label` is created.
     *
     * If set, all the parameters set in the `LabelLayer` `Style.text` will be overridden,
     * except for the `Style.text.anchor` parameter which can help place the label.
     */
    constructor(id, config = {}) {
        const {
            domElement,
            performance = true,
            forceClampToTerrain = false,
            margin,
            style = {},
            ...geometryConfig
        } = config;
        super(id, config.object3d || new THREE.Group(), geometryConfig);

        this.isLabelLayer = true;

        this.style = style instanceof Style ? style : new Style(style);

        this.buildExtent = true;
        this.crs = config.source.crs;
        this.performance = performance;
        this.forceClampToTerrain = forceClampToTerrain;
        this.margin = margin;

        this.labelDomelement = domElement;

        // The margin property defines a space around each label that cannot be occupied by another label.
        // For example, if some labelLayer has a margin value of 5, there will be at least 10 pixels
        // between each labels of the layer
        // TODO : this property should be moved to Style after refactoring style properties structure
        this.margin = config.margin;
    }

    // _setup(view): connects the layer to the view's renderer of its labels.
    // Called by the view when the layer is added.
    _setup() {
        throw new Error('In extended LabelLayer, you have to implement the method _setup!');
    }

    // _createLabelsNode(node): makes the labels node of a tile.
    _createLabelsNode() {
        throw new Error('In extended LabelLayer, you have to implement the method _createLabelsNode!');
    }

    // _createLabel(content, coordinates): creates one label in `convert`, while
    // the style is set to the context of the label's geometry. `content` comes
    // from the `domElement` option, if any.
    _createLabel() {
        throw new Error('In extended LabelLayer, you have to implement the method _createLabel!');
    }

    /**
     * Reads each {@link FeatureGeometry} that contains label configuration, and
     * creates the corresponding {@link Label}. To create a `Label`, a geometry
     * needs to have a `label` object with at least a few properties:
     * - `content`, which refers to `Label#content`
     * - `position`, which refers to `Label#position`
     * - (optional) `config`, containing miscellaneous configuration for the
     *   label
     *
     * The geometry (or its parent Feature) needs to have a Style set.
     *
     * @param {FeatureCollection} data - The FeatureCollection to read the
     * labels from.
     * @param {Extent|Tile} extentOrTile
     *
     * @returns {Label[]} An array containing all the created labels.
     */
    convert(data, extentOrTile) {
        const labels = [];

        // Converting the extent now is faster for further operation
        if (extentOrTile.isExtent) {
            extentOrTile.as(data.crs, _extent);
        } else {
            extentOrTile.toExtent(data.crs, _extent);
        }
        coord.crs = data.crs;

        context.setZoom(extentOrTile.zoom);

        data.features.forEach((f) => {
            if (f.style.text) {
                if (Object.keys(f.style.text).length === 0) {
                    return;
                }
            }

            context.setFeature(f);

            const featureField = f.style?.text?.field;

            // determine if the altitude needs update with ElevationLayer
            labels.needsAltitude = labels.needsAltitude || this._needsAltitude(f);

            f.geometries.forEach((g) => {
                context.setGeometry(g);
                this.style.setContext(context);
                const layerField = this.style.text && this.style.text.field;
                const geometryField = g.properties.style && g.properties.style.text && g.properties.style.text.field;
                let content;
                if (this.labelDomelement) {
                    content = readExpression(this.labelDomelement, context);
                } else if (!geometryField && !featureField && !layerField) {
                    // Check if there is an icon, with no text
                    if (!(g.properties.style && (g.properties.style.icon.source || g.properties.style.icon.key))
                        && !(f.style && f.style.icon && (f.style.icon.source || f.style.icon.key))
                        && !(this.style.icon && (this.style.icon.source || this.style.icon.key))) {
                        return;
                    }
                }

                if (this.style.zoom.min > this.style.context.zoom || this.style.zoom.max <= this.style.context.zoom) {
                    return;
                }

                // NOTE: this only works fine for POINT.
                // It needs more work for LINE and POLYGON as we currently only use the first point of the entity

                g.indices.forEach((i) => {
                    coord.setFromArray(f.vertices, g.size * i.offset);
                    // Transform coordinate to data.crs projection
                    coord.applyMatrix4(data.matrixWorld);

                    if (!_extent.isPointInside(coord)) { return; }

                    const label = this._createLabel(content, coord.clone());

                    label.layerId = this.id;
                    label.order = f.order;
                    label.padding = this.margin || label.padding;

                    labels.push(label);
                });
            });
        });

        return labels;
    }

    // whether the labels of a feature are clamped to the terrain with the
    // elevation layer: called by `convert` while the style context is set to the feature
    _needsAltitude(f) {
        // determine if altitude style is specified by the user
        const altitudeStyle = f.style?.point?.base_altitude;
        const isDefaultElevationStyle = altitudeStyle instanceof Function && altitudeStyle.name == 'baseAltitudeDefault';

        return this.forceClampToTerrain === true || (isDefaultElevationStyle && !f.hasRawElevationData);
    }

    // placeholder
    preUpdate(context, sources) {
        if (sources.has(this.parent)) {
            this.object3d.clear();
            this.#filterGrid.width = this.parent.maxScreenSizeNode * 0.5;
            this.#filterGrid.height = this.parent.maxScreenSizeNode * 0.5;
            this.#filterGrid.resize();
        }
    }

    // whether a child tile has finished loading its labels: a tile shows its
    // labels only once all its children have theirs
    _isChildReady(c) {
        return c.layerUpdateState && c.layerUpdateState[this.id]?.hasFinished();
    }

    #hasLabelChildren(object) {
        return object.children.every(c => this._isChildReady(c));
    }

    // Remove all labels invisible with pre-culling with screen grid
    // We use the screen grid with maximum size of node on screen
    #removeCulledLabels(node) {
        // copy labels array
        const labels = node.labels.slice();

        // reset filter
        this.#filterGrid.reset();

        // sort labels by order
        labels.sort((a, b) => b.order - a.order);

        labels.forEach((label) => {
            // get node dimensions
            node.nodeParent.extent.planarDimensions(nodeDimensions);
            coord.crs = node.nodeParent.extent.crs;

            // get west/north node coordinates
            coord.setFromValues(node.nodeParent.extent.west, node.nodeParent.extent.north, 0).toVector3(westNorthNode);

            // get label position
            coord.copy(label.coordinates).as(node.nodeParent.extent.crs, coord).toVector3(labelPosition);

            // transform label position to local node system
            labelPosition.sub(westNorthNode);
            labelPosition.y += nodeDimensions.y;
            labelPosition.divide(nodeDimensions).multiplyScalar(this.#filterGrid.width);

            // update the projected position to transform to local filter grid sytem
            label.updateProjectedPosition(labelPosition.x, labelPosition.y);

            // use screen grid to remove all culled labels
            if (!this.#filterGrid.insert(label)) {
                node.removeLabel(label);
            }
        });
    }

    update(context, layer, node) {
        if (!node.parent && node.link[layer.id]) {
            // if node has been removed dispose three.js resource
            ObjectRemovalHelper.removeChildrenAndCleanupRecursively(this, node);
            return;
        }

        const labelsNode = node.link[layer.id] || this._createLabelsNode(node);
        node.link[layer.id] = labelsNode;

        if (this.frozen || !node.visible || !this.visible) {
            return;
        }

        if (!node.material.visible && this.#hasLabelChildren(node)) {
            return labelsNode.hide();
        }

        const extentsDestination = node.getExtentsByProjection(this.source.crs) || [node.extent];
        const zoomDest = extentsDestination[0].zoom;

        if (zoomDest < layer.zoom.min || zoomDest > layer.zoom.max) {
            return labelsNode.hide();
        }

        if (node.layerUpdateState[this.id] === undefined) {
            node.layerUpdateState[this.id] = new LayerUpdateState();
        }

        if (!extentsDestination.some(e => this.source.hasData(e))) {
            node.layerUpdateState[this.id].noMoreUpdatePossible();
            return;
        } else if (this.#hasLabelChildren(node.parent)) {
            if (!node.material.visible) {
                labelsNode.needsUpdate = true;
            }
            labelsNode.show(context.camera);
            return;
        } else if (!node.layerUpdateState[this.id].canTryUpdate()) {
            return;
        }

        node.layerUpdateState[this.id].newTry();

        const command = {
            layer: this,
            extentsSource: extentsDestination,
            view: context.view,
            requester: node,
        };

        return context.scheduler.execute(command).then((result) => {
            if (!result) { return; }

            labelsNode.initialize();

            result.forEach((labels) => {
                // Clean if there isnt' parent
                if (!node.parent) {
                    labels.forEach((l) => {
                        // Label already attached to another tile: keep it
                        if (l.parent) { return; }
                        ObjectRemovalHelper.removeChildrenAndCleanupRecursively(this, l);
                        labelsNode.discardLabel(l);
                    });
                    return;
                }

                labelsNode.needsAltitude = labelsNode.needsAltitude || labels.needsAltitude;

                // Add all labels for this tile at once to batch it
                labels.forEach((label) => {
                    if (node.extent.isPointInside(label.coordinates)) {
                        labelsNode.addLabel(label);
                    }
                });
            });

            if (labelsNode.count()) {
                labelsNode.onLabelsLoaded();

                node.addEventListener('hidden', () => labelsNode.hide());

                // Necessary event listener, to remove any Label attached to
                node.addEventListener('removed', () => labelsNode.dispose());

                if (labelsNode.needsAltitude) {
                    for (const elevationTile of node.material?.elevationTiles || []) {
                        elevationTile.addEventListener('rasterElevationLevelChanged', () => { labelsNode.needsUpdate = true; });
                    }
                }

                if (this.performance) {
                    this.#removeCulledLabels(labelsNode);
                }
            }

            node.layerUpdateState[this.id].noMoreUpdatePossible();
        });
    }

    removeLabelsFromNodeRecursive(node) {
        node.children.forEach((c) => {
            // release the labels of the child's tiles before dropping its labels node
            this.removeLabelsFromNodeRecursive(c);
            if (c.link[this.id]) {
                delete c.link[this.id];
            }
        });

        node.link[this.id]?.dispose();
    }

    /**
     * All layer's objects are removed.
     * @param {boolean} [clearCache=false] Whether to clear the layer cache or not
     */
    delete(clearCache) {
        if (clearCache) {
            this.cache.clear();
        }

        this.parent.level0Nodes.forEach(obj => this.removeLabelsFromNodeRecursive(obj));
    }
}

export default LabelLayer;
