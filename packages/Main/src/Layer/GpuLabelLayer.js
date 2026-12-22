import LabelBase from 'Core/LabelBase';
import DEMUtils from 'Utils/DEMUtils';
import {
    Label as InstancedLabel,
    TextAlign,
    TextAnchorX,
    TextAnchorY,
    TextTransform,
    RotationAlignment,
} from '@itowns/labels';
import { rgba2rgb } from 'Core/StyleOptions';
import LabelLayer, { LabelsNode } from 'Layer/LabelLayer';

const capitalize = s => s.charAt(0).toUpperCase() + s.slice(1);

// The index of the nearest style anchor along one axis: 0, -0.5 or -1 for left
// or top, center or middle, right or bottom.
function anchorIndex(a) {
    return Math.min(2, Math.max(0, Math.round(-2 * a)));
}

// Splits a CSS colour into the colour without alpha, which THREE.Color reads,
// and its alpha (1 when it has none).
function splitAlpha(css) {
    const split = rgba2rgb(String(css)) ?? {};
    return { color: String(split.color), opacity: split.opacity ?? 1 };
}

/**
 * Reads the options of an instanced label from the style, which must be set to
 * the context of the label's geometry.
 *
 * @param {Style} style - The layer style.
 * @param {string} text - The label text.
 * @param {number[]} anchor - The anchor from `Style.getTextAnchorPosition()`.
 * @returns {object} Options for the `@itowns/labels` `Label` constructor.
 */
function instancedOptionsFromStyle(style, text, anchor) {
    const { size, offset } = style.text;
    const color = splitAlpha(style.text.color);
    const halo = splitAlpha(style.text.haloColor);
    return {
        text,
        // A text-font stack: the package reads weight and style from its names.
        font: style.text.font,
        fontSize: size,
        color: color.color,
        opacity: style.text.opacity * color.opacity,
        haloColor: halo.color,
        haloOpacity: halo.opacity,
        haloWidth: style.text.haloWidth,
        haloBlur: style.text.haloBlur,
        offset: [offset[0] / size, offset[1] / size], // px to em
        maxWidth: style.text.wrap,
        letterSpacing: style.text.spacing,
        textAlign: TextAlign[capitalize(style.text.justify)] ?? TextAlign.Auto,
        textTransform: TextTransform[capitalize(style.text.transform)] ?? TextTransform.None,
        anchorX: [TextAnchorX.Left, TextAnchorX.Center, TextAnchorX.Right][anchorIndex(anchor[0])],
        anchorY: [TextAnchorY.Top, TextAnchorY.Middle, TextAnchorY.Bottom][anchorIndex(anchor[1])],
        rotationAlignment: RotationAlignment.Viewport,
    };
}

/**
 * A label of a {@link GpuLabelLayer}. It has no DOM element: it holds the
 * options of the `@itowns/labels` label that draws it.
 *
 * @extends LabelBase
 */
class GpuLabel extends LabelBase {
    /**
     * @param {Coordinates} coordinates - The label coordinates; owned by the label.
     * @param {Style} style - The layer style, set to the context of the label's geometry.
     * @param {string} text - The label text.
     */
    constructor(coordinates, style, text) {
        super(coordinates, style);
        this.instancedOptions = instancedOptionsFromStyle(style, text, this.anchor);
    }
}

// The `performance` filter's box for a GPU label is estimated from its text,
// at this average glyph advance in em.
const GLYPH_ADVANCE = 0.55;

function ensureEstimatedOffset(label, instanced) {
    if (label.offset) { return; }

    const { text, fontSize, lineHeight } = instanced;
    const longestLine = text.split('\n').reduce((m, l) => Math.max(m, l.length), 0);
    label.setDimensions(Math.max(fontSize, longestLine * fontSize * GLYPH_ADVANCE), fontSize * lineHeight);
}

/**
 * The labels of one tile, drawn by the view's instanced label manager: each
 * label has one `@itowns/labels` label in the manager, added hidden and shown
 * with the tile.
 */
class GpuLabelsNode extends LabelsNode {
    #labelsVisible = false;

    constructor(node, layer) {
        super(node);
        if (!layer.manager) {
            throw new Error('A GPU label layer makes labels once it is added to a view');
        }
        this.layer = layer;
        this.manager = layer.manager;
        // Instanced label of each label of this node.
        this.instancedLabels = new Map();
        // GPU labels are drawn in 3D, on the interpolated terrain.
        this.readZ = DEMUtils.PRECISE_READ_Z;
    }

    get labels() {
        return [...this.instancedLabels.keys()];
    }

    count() {
        return this.instancedLabels.size;
    }

    addLabel(label) {
        super.addLabel(label);

        // The space kept free around the label: the layer's `margin`, as for DOM labels.
        const instanced = new InstancedLabel({
            ...label.instancedOptions,
            padding: label.padding,
            visible: this.#labelsVisible,
        });
        ensureEstimatedOffset(label, instanced);
        this.instancedLabels.set(label, instanced);
        this.manager.addLabel(instanced);
    }

    removeLabel(label) {
        const instanced = this.instancedLabels.get(label);
        if (instanced) {
            this.manager.removeLabel(instanced);
            this.instancedLabels.delete(label);
        }
    }

    onLabelsLoaded() {
        this.layer.requestRedraw();
    }

    // Shown labels fade in. They are placed again after a tile or elevation
    // change, then culled by the globe's horizon.
    show(camera) {
        this.#setLabelsVisible(true);
        if (this.needsUpdate) {
            this.labels.forEach(l => this.updatePosition(l));
            this.needsUpdate = false;
            this.layer.requestRedraw();
        }
        this.#cullHorizon(camera);
    }

    // Hidden labels fade out.
    hide() {
        this.#setLabelsVisible(false);
    }

    dispose() {
        this.manager.removeLabels([...this.instancedLabels.values()]);
        this.instancedLabels.clear();
        this.layer.requestRedraw();
    }

    updatePosition(label) {
        super.updatePosition(label);

        const instanced = this.instancedLabels.get(label);
        if (instanced && !instanced.position.equals(label.position)) {
            instanced.position = label.position;
        }
    }

    #setLabelsVisible(visible) {
        if (this.#labelsVisible === visible) { return; }
        this.#labelsVisible = visible;
        this.layer.requestRedraw();
        this.instancedLabels.forEach((l) => { l.visible = visible; });
    }

    // Hides the labels the globe's horizon hides. Only labels with a
    // `horizonCullingPoint` are tested.
    #cullHorizon(camera) {
        for (const [label, instanced] of this.instancedLabels) {
            if (!label.horizonCullingPoint) { return; }
            instanced.visible = !this.layer.parent.pointCulling(label.horizonCullingPoint, camera);
        }
    }
}

/**
 * A layer to handle a bunch of labels as GPU instanced text, drawn by the
 * view's `InstancedLabelRenderer` with the `@itowns/labels` package. Usually
 * made with the option `addLabelLayer: { instanced: true }` of a layer (see the
 * `vector_tile_instanced_labels` example). Icons are not drawn; labels of
 * features without altitude are clamped to the terrain.
 *
 * @extends LabelLayer
 *
 * @property {boolean} isGpuLabelLayer - Used to checkout whether this layer is
 * a GpuLabelLayer. Default is true. You should not change this, as it is used
 * internally for optimisation.
 * @category Layer
 */
class GpuLabelLayer extends LabelLayer {
    #view;

    /**
     * @param {string} id - The id of the layer, that should be unique.
     * @param {object} [config] - The configuration of {@link LabelLayer}. With
     * `performance`, the boxes of the labels are estimated from their text.
     * With `domElement`, its text content is the label text.
     */
    constructor(id, config = {}) {
        super(id, config);

        this.isGpuLabelLayer = true;
    }

    get visible() {
        return super.visible;
    }

    set visible(value) {
        super.visible = value;
        // The update stops at a hidden layer: the labels of its tiles are
        // hidden here. The parent is unset while the base constructor runs.
        if (!value) {
            this.parent?.level0Nodes.forEach(root => root.traverse((tile) => {
                tile.link?.[this.id]?.hide();
            }));
        }
    }

    _setup(view) {
        this.#view = view;
        this.manager = view.mainLoop.gfxEngine.instancedLabelRenderer.manager;
    }

    // Asks the view for a new frame, which draws the changes of the labels.
    requestRedraw() {
        this.#view?.notifyChange();
    }

    _needsAltitude(f) {
        // GPU labels of features without altitude are always clamped.
        return this.forceClampToTerrain === true || !f.hasRawElevationData;
    }

    _createLabel(content, coordinates) {
        const text = typeof content === 'string'
            ? content
            : content?.textContent ?? this.style.text.field ?? '';
        return new GpuLabel(coordinates, this.style, text);
    }

    _createLabelsNode(node) {
        return new GpuLabelsNode(node, this);
    }

    _isChildReady(child) {
        // A child outside the frustum is never updated, so GPU labels do not
        // wait for it.
        return !child.visible || super._isChildReady(child);
    }
}

export default GpuLabelLayer;
