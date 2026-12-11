import * as THREE from 'three';
import Label from 'Core/Label';
import LabelLayerBase, { LabelsNode } from 'Layer/LabelLayerBase';

import type { Coordinates } from '@itowns/geographic';
import type TileMesh from 'Core/TileMesh';
import type View from 'Core/View';
import type Label2DRenderer from 'Renderer/Label2DRenderer';
import type { LabelLayerBaseParameters } from 'Layer/LabelLayerBase';

/** A node in the tree data structure of label divs. */
class DomNode {
    readonly dom: HTMLDivElement;
    #domVisibility = false;

    constructor() {
        this.dom = document.createElement('div');

        this.dom.style.display = 'none';

        this.visible = true;
    }

    get visible() { return this.#domVisibility; }

    set visible(v: boolean) {
        if (v !== this.#domVisibility) {
            this.#domVisibility = v;
            this.dom.style.display = v ? 'block' : 'none';
        }
    }

    hide() { this.visible = false; }

    show() { this.visible = true; }

    add(node: DomNode) {
        this.dom.append(node.dom);
    }
}

/** A tile's element, holding the container of its labels. */
type TileDomElements = DomNode & { labels: DomNode };

/**
 * The DOM labels of one tile: each label is a 3D child of the node, and its
 * element is in the node's labels container. The node is shown by adding it to
 * the layer's `object3d`, whose nodes the `Label2DRenderer` places on each
 * render.
 */
class DomLabelsNode extends LabelsNode {
    readonly layer: LabelLayer;
    /** Set by `initialize`, once the tile's labels are read; removed with the tile. */
    domElements?: TileDomElements;

    constructor(node: TileMesh, layer: LabelLayer) {
        super(node);
        this.layer = layer;
    }

    // The children of the node are its labels.
    get labels() {
        return this.children as Label[];
    }

    labelCount() {
        return this.children.length;
    }

    /**
     * @returns The container of the tile's labels.
     * @throws {Error} Before `initialize`.
     */
    labelsContainer(): DomNode {
        if (!this.domElements) {
            throw new Error('A tile\'s DOM is initialized before its labels are added');
        }
        return this.domElements.labels;
    }

    // Creates the tile's element in the element of its closest ancestor that
    // has one: removing a tile's element removes its descendants' too. The
    // labels container is displayed but transparent, so that the labels can be
    // measured as they are added.
    initialize() {
        const root = new DomNode();
        const labels = new DomNode();
        root.add(labels);
        labels.dom.style.opacity = '0';
        this.domElements = Object.assign(root, { labels });
        this.#findClosestDomElement(this.nodeParent).add(this.domElements);
    }

    // Adds the label as a child and its element to the container, then measures it.
    addLabel(label: Label) {
        super.addLabel(label);
        this.add(label);
        this.labelsContainer().dom.append(label.content);
        label.initDimensions();
    }

    removeLabel(label: Label) {
        this.remove(label);
        this.labelsContainer().dom.removeChild(label.content);
    }

    discardLabel(label: Label) {
        this.layer.label2dRenderer?.removeLabelDOM(label);
    }

    // Hidden until the 2D renderer shows the node's labels.
    onLabelsLoaded() {
        const labels = this.labelsContainer();
        labels.hide();
        labels.dom.style.opacity = '1.0';
    }

    show() {
        this.layer.object3d.add(this);
    }

    // The 2D renderer hides the labels on its next render.
    hide() {
        this.layer.toHide.add(this);
    }

    dispose() {
        if (this.domElements) {
            this.domElements.dom.remove();
            delete this.domElements;
        }
    }

    // The element of the nearest ancestor tile that has one, or the layer's root.
    #findClosestDomElement(node: THREE.Object3D): DomNode {
        const parent = node.parent as TileMesh | null;
        if (parent?.isTileMesh) {
            return (parent.link[this.layer.id] as DomLabelsNode | undefined)?.domElements
                || this.#findClosestDomElement(parent);
        } else {
            return this.layer.domElement;
        }
    }
}

/**
 * Labels of point features as DOM elements, placed by the view's
 * `Label2DRenderer`. Usually made with the `addLabelLayer` option of a layer
 * (see the `vector_tile_raster_2d` example). {@link InstancedLabelLayer} draws
 * them as GPU instanced text.
 */
class LabelLayer extends LabelLayerBase {
    /** The layer's root element, holding the elements of its tiles. */
    readonly domElement: DomNode;
    /** Labels nodes the 2D renderer hides on its next render. */
    readonly toHide: THREE.Group;
    /** The view's renderer of DOM labels, set when the layer is added to a view. */
    label2dRenderer?: Label2DRenderer;

    /**
     * @param id - The layer id, unique in the view.
     * @param config - Options; other elements are merged into the layer.
     * @param config.performance - Removes, in each tile, the labels that
     * overlap one already kept, highest order first. Default is true.
     * @param config.domElement - The element of every label, or a function of
     * a feature's properties returning it. It replaces the style's text, except
     * `text.anchor`.
     */
    constructor(id: string, config: LabelLayerBaseParameters) {
        super(id, config);

        this.domElement = new DomNode();
        this.domElement.show();
        this.domElement.dom.id = `itowns-label-${this.id}`;

        this.toHide = new THREE.Group();
    }

    get visible(): boolean {
        return super.visible;
    }

    set visible(value: boolean) {
        super.visible = value;
        // The base constructor sets visibility before the root element exists.
        if (value) {
            this.domElement?.show();
        } else {
            this.domElement?.hide();
        }
    }

    /**
     * @returns The labels nodes shown, which the 2D renderer places.
     */
    get submittedLabelNodes() {
        return this.object3d.children as DomLabelsNode[];
    }

    _setup(view: View) {
        this.label2dRenderer = view.mainLoop.gfxEngine.label2dRenderer;
        this.label2dRenderer.registerLayer(this);
    }

    // The tiles whose labels are shown add their node again on each update of
    // the parent layer.
    preUpdate(context: unknown, sources: Set<unknown>) {
        if (sources.has(this.parent)) {
            this.object3d.clear();
        }
        super.preUpdate(context, sources);
    }

    protected _createLabelsNode(node: TileMesh) {
        return new DomLabelsNode(node, this);
    }

    protected _createLabel(content: HTMLElement | string | undefined, coordinates: Coordinates): Label {
        return new Label(content, coordinates, this.style);
    }

    /**
     * Removes the element of a tile's labels from the page.
     *
     * @param node - The tile.
     */
    removeNodeDomElement(node: TileMesh) {
        (node.link[this.id] as DomLabelsNode | undefined)?.dispose();
    }

    /**
     * Removes the layer's elements and releases the labels of every tile.
     * @param clearCache - Whether to clear the layer cache too.
     */
    delete(clearCache?: boolean) {
        // Also removes the layer's root element from the page.
        this.label2dRenderer?.unregisterLayer(this);

        super.delete(clearCache);
    }
}

export default LabelLayer;
