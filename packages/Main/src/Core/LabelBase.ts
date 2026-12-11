import * as THREE from 'three';
import { Coordinates } from '@itowns/geographic';
import DEMUtils from 'Utils/DEMUtils';

import type Style from 'Core/Style';
import type TileMesh from 'Core/TileMesh';

const coord = new Coordinates('EPSG:4326');

/** A box around a label's anchor, in px. */
export interface LabelBox {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

/** The style categories labels read, which `Style` defines at runtime. */
export type LabelStyle = Style & {
    text: {
        /** The label text, once the style is set to a geometry's context. */
        field?: string;
        size: number;
        offset: [number, number];
        color: unknown;
        haloColor: unknown;
        opacity: number;
        haloWidth: number;
        haloBlur: number;
        wrap: number;
        spacing: number;
        justify: string;
        transform: string;
        /** A text-font stack, such as `['Open Sans Regular', 'Arial Unicode MS Regular']`. */
        font: string[];
    };
    icon?: { source?: unknown; key?: unknown };
    zoom: { min: number; max: number };
    point?: { base_altitude?: unknown };
    context: { zoom: number };
};

function isStyle(style: Partial<LabelStyle>): style is LabelStyle {
    return !!style.isStyle;
}

/** The tile layer a label reads its altitude from. */
export interface ElevationTileLayer {
    attachedLayers: { isElevationLayer?: boolean }[];
}

/**
 * The parts of a label that do not depend on how it is drawn: its position,
 * its box around the anchor and the order and padding the label placement
 * reads. {@link Label} draws it as a DOM element.
 */
class LabelBase extends THREE.Object3D {
    /**
     * Used to checkout whether this object is a Label. Default is true. You
     * should not change this, as it is used internally for optimisation.
     */
    readonly isLabel: boolean;
    /** Id of the layer that made the label, if any. */
    layerId?: string;
    /** The coordinates of the label. */
    coordinates: Coordinates;
    /** The position on the screen, in px from the top left corner. */
    projectedPosition: { x: number; y: number };
    /** The box on the screen, padding included, set by `updateProjectedPosition`. */
    boundaries: LabelBox;
    /** The anchor of the text, as fractions of its size. */
    anchor: number[];
    /** The offset of the text from its anchor, in px. */
    styleOffset: number[];
    /** The box around the anchor, set by `setDimensions`. */
    offset?: LabelBox;
    /** The box of the icon around the anchor, if any. */
    iconOffset: LabelBox;
    zoom: { min: number; max: number };
    /**
     * Order of the label that will be read from the style. It helps sorting
     * and prioritizing a Label during render.
     */
    order: number;
    /** Sets the padding area on all four sides of the label at once. */
    padding: number;
    /** Tested against the globe's horizon; set on low-level globe tiles only. */
    horizonCullingPoint?: THREE.Vector3;

    /**
     * @param coordinates - The world coordinates, where to place the label.
     * @param style - The style the anchor, offset, zoom range and order are
     * read from: a `Style`, or plain options without anchor and offset.
     */
    constructor(coordinates: Coordinates, style: Partial<LabelStyle> & { order?: number } = {}) {
        if (coordinates == undefined) {
            throw new Error('coordinates are mandatory to add a Label');
        }

        super();

        this.isLabel = true;
        this.coordinates = coordinates;

        this.projectedPosition = { x: 0, y: 0 };
        this.boundaries = { left: 0, right: 0, top: 0, bottom: 0 };

        if (isStyle(style)) {
            this.anchor = style.getTextAnchorPosition();
            this.styleOffset = style.text.offset;
        } else {
            this.anchor = [0, 0];
            this.styleOffset = [0, 0];
        }

        this.iconOffset = { left: 0, right: 0, top: 0, bottom: 0 };

        this.zoom = {
            min: style.zoom?.min ?? 2,
            max: style.zoom?.max ?? 24,
        };

        this.order = style.order || 0;
        // Padding value, to avoid labels being too close to each other.
        this.padding = 2;
    }

    /**
     * Moves a label on the screen, using screen coordinates. It updates the
     * boundaries as it moves it.
     *
     * @param x - X coordinates in pixels, from left.
     * @param y - Y coordinates in pixels, from top.
     * @throws {Error} Before the label is measured.
     */
    updateProjectedPosition(x: number, y: number) {
        const X = Math.round(x);
        const Y = Math.round(y);
        if (X != this.projectedPosition.x || Y != this.projectedPosition.y) {
            const offset = this.offset;
            if (!offset) {
                throw new Error('A label is measured, with setDimensions, before it is placed');
            }

            this.projectedPosition.x = X;
            this.projectedPosition.y = Y;

            this.boundaries.left = x + offset.left - this.padding;
            this.boundaries.right = x + offset.right + this.padding;
            this.boundaries.top = y + offset.top - this.padding;
            this.boundaries.bottom = y + offset.bottom + this.padding;

            // The boundaries of the label are the union of the boundaries of the text
            // and the boundaries of the icon, if it exists.
            // Checking if this.icon is not only zeros is mandatory, to prevent case
            // when a boundary is set to x or y coordinate
            if (
                this.iconOffset.left !== 0 || this.iconOffset.right !== 0
                || this.iconOffset.top !== 0 || this.iconOffset.bottom !== 0
            ) {
                this.boundaries.left = Math.min(this.boundaries.left, x + this.iconOffset.left);
                this.boundaries.right = Math.max(this.boundaries.right, x + this.iconOffset.right);
                this.boundaries.top = Math.min(this.boundaries.top, y + this.iconOffset.top);
                this.boundaries.bottom = Math.max(this.boundaries.bottom, y + this.iconOffset.bottom);
            }
        }
    }

    /**
     * Sets the label's box around its anchor, `offset`, from the label's size.
     *
     * @param width - The label width, in px.
     * @param height - The label height, in px.
     */
    setDimensions(width: number, height: number) {
        const left = width * this.anchor[0] + this.styleOffset[0];
        const top = height * this.anchor[1] + this.styleOffset[1];
        this.offset = { left, top, right: left + width, bottom: top + height };
    }

    /**
     * Places the label in the scene, at its coordinates.
     *
     * @param crs - The CRS of the scene.
     */
    update3dPosition(crs: string) {
        this.coordinates.as(crs, coord).toVector3(this.position);
        this.updateMatrixWorld();
    }

    /**
     * Sets the altitude of the label's coordinates from the elevation layer.
     *
     * @param layer - The layer holding the elevation.
     * @param nodes - The tiles to read first.
     * @param readZ - `DEMUtils.FAST_READ_Z`, the nearest elevation sample, or
     * `DEMUtils.PRECISE_READ_Z`, interpolated as the terrain is drawn.
     */
    updateElevationFromLayer(layer: ElevationTileLayer, nodes?: TileMesh[], readZ: number = DEMUtils.FAST_READ_Z) {
        if (layer.attachedLayers.filter(l => l.isElevationLayer).length == 0) {
            return;
        }

        let elevation = Math.max(0, DEMUtils.getElevationValueAt(layer, this.coordinates, readZ, nodes));

        if (isNaN(elevation)) {
            elevation = Math.max(0, DEMUtils.getElevationValueAt(layer, this.coordinates, readZ));
        }

        if (!isNaN(elevation) && elevation != this.coordinates.z) {
            this.coordinates.z = elevation;
        }
    }

    /** Moves the horizon culling point, if any, to the label's world position. */
    updateHorizonCullingPoint() {
        if (this.horizonCullingPoint) {
            this.getWorldPosition(this.horizonCullingPoint);
        }
    }
}

export default LabelBase;
