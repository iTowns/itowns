import * as THREE from 'three';
import Label from 'Core/Label';
import LabelLayer, { LabelsNode } from 'Layer/LabelLayer';

/**
 * DomNode is a node in the tree data structure of labels divs.
 *
 * @category Layer
 */
class DomNode {
    #domVisibility = false;

    constructor() {
        this.dom = document.createElement('div');

        this.dom.style.display = 'none';

        this.visible = true;
    }

    get visible() { return this.#domVisibility; }

    set visible(v) {
        if (v !== this.#domVisibility) {
            this.#domVisibility = v;
            this.dom.style.display = v ? 'block' : 'none';
        }
    }

    hide() { this.visible = false; }

    show() { this.visible = true; }

    add(node) {
        this.dom.append(node.dom);
    }
}

/**
 * The DOM labels of one tile: each label is a 3D child of the node, and its
 * element is in the node's labels container. The node is shown by adding it to
 * the layer's `object3d`, whose nodes the `Label2DRenderer` places on each
 * render.
 */
class DomLabelsNode extends LabelsNode {
    constructor(node, layer) {
        super(node);
        this.layer = layer;
    }

    // instantiate dom elements, in the element of the closest ancestor tile
    // that has one: removing a tile's element removes its descendants' too.
    initialize() {
        // create root dom
        this.domElements = new DomNode();
        // create labels container dom
        this.domElements.labels = new DomNode();

        this.domElements.add(this.domElements.labels);

        this.domElements.labels.dom.style.opacity = '0';

        this.#findClosestDomElement(this.nodeParent).add(this.domElements);
    }

    // add node label
    // add label 3d and dom label
    addLabel(label) {
        super.addLabel(label);

        // add 3d object
        this.add(label);

        // add dom label
        this.domElements.labels.dom.append(label.content);

        // Batch update the dimensions of labels all at once to avoid
        // redraw for at least this tile.
        label.initDimensions();
    }

    // remove node label
    // remove label 3d and dom label
    removeLabel(label) {
        // remove 3d object
        this.remove(label);

        // remove dom label
        this.domElements.labels.dom.removeChild(label.content);
    }

    // return labels count
    count() {
        return this.children.length;
    }

    get labels() {
        return this.children;
    }

    discardLabel(label) {
        this.layer.label2dRenderer?.removeLabelDOM(label);
    }

    // hidden until the 2D renderer shows the node's labels
    onLabelsLoaded() {
        this.domElements.labels.hide();
        this.domElements.labels.dom.style.opacity = '1.0';
    }

    show() {
        this.layer.object3d.add(this);
    }

    // the 2D renderer hides the labels on its next render
    hide() {
        this.layer.toHide.add(this);
    }

    dispose() {
        if (this.domElements) {
            this.domElements.dom.remove();
            delete this.domElements;
        }
    }

    #findClosestDomElement(node) {
        if (node.parent?.isTileMesh) {
            return node.parent.link[this.layer.id]?.domElements || this.#findClosestDomElement(node.parent);
        } else {
            return this.layer.domElement;
        }
    }
}

/**
 * A layer to handle a bunch of `Label` as DOM elements, placed by the view's
 * `Label2DRenderer`. This layer can be created on its own, but it is better to
 * use the option `addLabelLayer` on another `Layer` to let it work with it (see
 * the `vector_tile_raster_2d` example). {@link GpuLabelLayer} draws the labels
 * as GPU instanced text.
 *
 * `itowns.LabelLayer` is this class, kept for compatibility.
 *
 * @extends LabelLayer
 * @category Layer
 */
class DomLabelLayer extends LabelLayer {
    /**
     * @param {string} id - The id of the layer, that should be unique.
     * @param {object} [config] - The configuration of {@link LabelLayer}.
     */
    constructor(id, config = {}) {
        super(id, config);

        this.domElement = new DomNode();
        this.domElement.show();
        this.domElement.dom.id = `itowns-label-${this.id}`;

        this.toHide = new THREE.Group();
    }

    get visible() {
        return super.visible;
    }

    set visible(value) {
        super.visible = value;
        if (value) {
            this.domElement?.show();
        } else {
            this.domElement?.hide();
        }
    }

    get submittedLabelNodes() {
        return this.object3d.children;
    }

    _setup(view) {
        this.label2dRenderer = view.mainLoop.gfxEngine.label2dRenderer;
        this.label2dRenderer.registerLayer(this);
    }

    _createLabelsNode(node) {
        return new DomLabelsNode(node, this);
    }

    _createLabel(content, coordinates) {
        return new Label(content, coordinates, this.style);
    }

    removeNodeDomElement(node) {
        node.link[this.id]?.dispose();
    }

    /**
     * All layer's objects and domElements are removed.
     * @param {boolean} [clearCache=false] Whether to clear the layer cache or not
     */
    delete(clearCache) {
        // also removes the layer's root element from the page
        this.label2dRenderer?.unregisterLayer(this);

        super.delete(clearCache);
    }
}

export default DomLabelLayer;
