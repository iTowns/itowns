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
import LabelLayerBase, { LabelsNode } from 'Layer/LabelLayerBase';

import type { InstancedLabelManager, LabelOptions } from '@itowns/labels';
import type { Coordinates } from '@itowns/geographic';
import type TileMesh from 'Core/TileMesh';
import type View from 'Core/View';
import type Camera from 'Renderer/Camera';
import type { LabelStyle } from 'Core/LabelBase';
import type { LabelFeature, LabelLayerBaseParameters } from 'Layer/LabelLayerBase';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * @param a - A style anchor along one axis: 0, -0.5 or -1 for left or top,
 * center or middle, right or bottom.
 * @returns The index of the nearest of those three.
 */
function anchorIndex(a: number) {
    return Math.min(2, Math.max(0, Math.round(-2 * a)));
}

/**
 * Splits a CSS colour into the colour without alpha, which THREE.Color reads,
 * and its alpha.
 *
 * @param css - A CSS colour, with or without alpha.
 * @returns The colour without alpha, and the alpha (1 when it has none).
 */
function splitAlpha(css: unknown): { color: string; opacity: number } {
    const split: { color?: unknown; opacity?: number } = rgba2rgb(String(css)) ?? {};
    return { color: String(split.color), opacity: split.opacity ?? 1 };
}

/**
 * Reads the options of an instanced label from the style, which must be set to
 * the context of the label's geometry.
 *
 * @param style - The layer style.
 * @param text - The label text.
 * @param anchor - The anchor from `Style.getTextAnchorPosition()`.
 * @returns Options for the `@itowns/labels` `Label` constructor.
 */
function instancedOptionsFromStyle(style: LabelStyle, text: string, anchor: number[]): LabelOptions {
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
        textAlign: TextAlign[capitalize(style.text.justify) as keyof typeof TextAlign] ?? TextAlign.Auto,
        textTransform: TextTransform[capitalize(style.text.transform) as keyof typeof TextTransform]
            ?? TextTransform.None,
        anchorX: [TextAnchorX.Left, TextAnchorX.Center, TextAnchorX.Right][anchorIndex(anchor[0])],
        anchorY: [TextAnchorY.Top, TextAnchorY.Middle, TextAnchorY.Bottom][anchorIndex(anchor[1])],
        rotationAlignment: RotationAlignment.Viewport,
    };
}

/**
 * A label of an {@link InstancedLabelLayer}. It has no DOM element: it holds
 * the options of the `@itowns/labels` label that draws it.
 */
class InstancedLayerLabel extends LabelBase {
    /** The options of the label's `@itowns/labels` label, read from the style. */
    readonly instancedOptions: LabelOptions;

    /**
     * @param coordinates - The label coordinates; owned by the label.
     * @param style - The layer style, set to the context of the label's geometry.
     * @param text - The label text.
     */
    constructor(coordinates: Coordinates, style: LabelStyle, text: string) {
        super(coordinates, style);
        this.instancedOptions = instancedOptionsFromStyle(style, text, this.anchor);
    }
}

// The `performance` filter's box for an instanced label is estimated from its
// text, at this average glyph advance in em.
const GLYPH_ADVANCE = 0.55;

function ensureEstimatedOffset(label: InstancedLayerLabel, instanced: InstancedLabel) {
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
class InstancedLabelsNode extends LabelsNode {
    readonly layer: InstancedLabelLayer;
    readonly manager: InstancedLabelManager;
    /** Instanced label of each label of this node. */
    readonly instancedLabels = new Map<InstancedLayerLabel, InstancedLabel>();
    #labelsVisible = false;

    constructor(node: TileMesh, layer: InstancedLabelLayer) {
        super(node);
        if (!layer.manager) {
            throw new Error('An instanced label layer makes labels once it is added to a view');
        }
        this.layer = layer;
        this.manager = layer.manager;
        // Instanced labels are drawn in 3D, on the interpolated terrain.
        this.readZ = DEMUtils.PRECISE_READ_Z;
    }

    get labels(): InstancedLayerLabel[] {
        return [...this.instancedLabels.keys()];
    }

    labelCount() {
        return this.instancedLabels.size;
    }

    addLabel(label: InstancedLayerLabel) {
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

    removeLabel(label: InstancedLayerLabel) {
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
    show(camera: Camera) {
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

    updatePosition(label: InstancedLayerLabel) {
        super.updatePosition(label);

        const instanced = this.instancedLabels.get(label);
        if (instanced && !instanced.position.equals(label.position)) {
            instanced.position = label.position;
        }
    }

    #setLabelsVisible(visible: boolean) {
        if (this.#labelsVisible === visible) { return; }
        this.#labelsVisible = visible;
        this.layer.requestRedraw();
        this.instancedLabels.forEach((l) => { l.visible = visible; });
    }

    // Hides the labels the globe's horizon hides. Only labels with a
    // `horizonCullingPoint` are tested.
    #cullHorizon(camera: Camera) {
        for (const [label, instanced] of this.instancedLabels) {
            if (!label.horizonCullingPoint) { return; }
            instanced.visible = !this.layer.parent.pointCulling(label.horizonCullingPoint, camera);
        }
    }
}

/**
 * Labels of point features as GPU instanced text, drawn by the view's
 * `InstancedLabelRenderer`. Usually made with the option
 * `addLabelLayer: { instanced: true }` of a layer (see the
 * `vector_tile_instanced_labels` example). Icons are not drawn; labels of
 * features without altitude are clamped to the terrain.
 */
class InstancedLabelLayer extends LabelLayerBase {
    /** Always true; identifies instanced label layers. */
    readonly isInstancedLabelLayer: boolean;
    /** The view's instanced label manager, set when the layer is added to a view. */
    manager?: InstancedLabelManager;
    #view?: View;

    /**
     * @param id - The layer id, unique in the view.
     * @param config - Options; other elements are merged into the layer.
     * @param config.performance - Removes, in each tile, the labels that
     * overlap one already kept, highest order first, with sizes estimated from
     * the text. Default is true.
     * @param config.forceClampToTerrain - Clamp the labels of every feature to
     * the terrain, including features with an altitude. Default is false.
     * @param config.domElement - An HTML domElement, or a method returning one
     * from the properties of each feature: its text content is the label text.
     */
    constructor(id: string, config: LabelLayerBaseParameters) {
        super(id, config);

        this.isInstancedLabelLayer = true;
    }

    get visible(): boolean {
        return super.visible;
    }

    set visible(value: boolean) {
        super.visible = value;
        // The update stops at a hidden layer: the labels of its tiles are
        // hidden here. The parent is unset while the base constructor runs.
        if (!value) {
            this.parent?.level0Nodes.forEach(root => root.traverse((tile) => {
                ((tile as Partial<TileMesh>).link?.[this.id] as InstancedLabelsNode | undefined)?.hide();
            }));
        }
    }

    _setup(view: View) {
        this.#view = view;
        this.manager = view.mainLoop.gfxEngine.instancedLabelRenderer.manager;
    }

    /** Asks the view for a new frame, which draws the changes of the labels. */
    requestRedraw() {
        this.#view?.notifyChange();
    }

    protected _needsAltitude(feature: LabelFeature) {
        // Instanced labels of features without altitude are always clamped.
        return this.forceClampToTerrain === true || !feature.hasRawElevationData;
    }

    protected _createLabel(content: HTMLElement | string | undefined, coordinates: Coordinates) {
        const text = typeof content === 'string'
            ? content
            : content?.textContent ?? this.style.text.field ?? '';
        return new InstancedLayerLabel(coordinates, this.style, text);
    }

    protected _createLabelsNode(node: TileMesh) {
        return new InstancedLabelsNode(node, this);
    }

    protected _isChildReady(child: TileMesh) {
        // A child outside the frustum is never updated, so instanced labels
        // do not wait for it.
        return !child.visible || super._isChildReady(child);
    }
}

export default InstancedLabelLayer;
