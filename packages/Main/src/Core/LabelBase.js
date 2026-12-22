import * as THREE from 'three';
import DEMUtils from 'Utils/DEMUtils';
import { Coordinates } from '@itowns/geographic';

const coord = new Coordinates('EPSG:4326');

/**
 * The parts of a label that do not depend on how it is drawn: its position,
 * its box around the anchor, and the order and padding the label placement
 * reads. {@link Label} draws it as a DOM element.
 *
 * @property {boolean} isLabel - Used to checkout whether this object is a
 * Label. Default is true. You should not change this, as it is used internally
 * for optimisation.
 * @property {THREE.Vector3} position - The position in the 3D world of the
 * label.
 * @property {number} padding - sets the padding area on all four sides of an element at once.
 * @property {Coordinates} coordinates - The coordinates of the label.
 * @property {number} order - Order of the label that will be read from the
 * style. It helps sorting and prioritizing a Label during render.
 */
class LabelBase extends THREE.Object3D {
    /**
     * @param {Coordinates} coordinates - The world coordinates, where to place
     * the Label.
     * @param {Style|object} style - The style the anchor, offset, zoom range
     * and order are read from.
     */
    constructor(coordinates, style = {}) {
        if (coordinates == undefined) {
            throw new Error('coordinates are mandatory to add a Label');
        }

        super();

        this.isLabel = true;
        this.coordinates = coordinates;

        this.projectedPosition = { x: 0, y: 0 };
        this.boundaries = { left: 0, right: 0, top: 0, bottom: 0 };

        if (style.isStyle) {
            this.anchor = style.getTextAnchorPosition();
            this.styleOffset = style.text.offset;
        } else {
            this.anchor = [0, 0];
            this.styleOffset = [0, 0];
        }

        this.iconOffset = { left: 0, right: 0, top: 0, bottom: 0 };

        this.zoom = {
            min: style.zoom && style.zoom.min != undefined ? style.zoom.min : 2,
            max: style.zoom && style.zoom.max != undefined ? style.zoom.max : 24,
        };

        this.order = style.order || 0;
        // Padding value, to avoid labels being too close to each other.
        this.padding = 2;
    }

    /**
     * Moves a label on the screen, using screen coordinates. It updates the
     * boundaries as it moves it.
     *
     * @param {number} x - X coordinates in pixels, from left.
     * @param {number} y - Y coordinates in pixels, from top.
     */
    updateProjectedPosition(x, y) {
        const X = Math.round(x);
        const Y = Math.round(y);
        if (X != this.projectedPosition.x || Y != this.projectedPosition.y) {
            this.projectedPosition.x = X;
            this.projectedPosition.y = Y;

            this.boundaries.left = x + this.offset.left - this.padding;
            this.boundaries.right = x + this.offset.right + this.padding;
            this.boundaries.top = y + this.offset.top - this.padding;
            this.boundaries.bottom = y + this.offset.bottom + this.padding;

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
     * @param {number} width - The label width, in px.
     * @param {number} height - The label height, in px.
     */
    setDimensions(width, height) {
        this.offset = {
            left: width * this.anchor[0] + this.styleOffset[0],
            top: height * this.anchor[1] + this.styleOffset[1],
        };
        this.offset.right = this.offset.left + width;
        this.offset.bottom = this.offset.top + height;
    }

    update3dPosition(crs) {
        this.coordinates.as(crs, coord).toVector3(this.position);
        this.updateMatrixWorld();
    }

    /**
     * Sets the altitude of the label's coordinates from the elevation layer.
     *
     * @param {TiledGeometryLayer} layer - The layer holding the elevation.
     * @param {TileMesh[]} [nodes] - The tiles to read first.
     * @param {number} [readZ=DEMUtils.FAST_READ_Z] - `DEMUtils.FAST_READ_Z`, the
     * nearest elevation sample, or `DEMUtils.PRECISE_READ_Z`, interpolated as
     * the terrain is drawn.
     */
    updateElevationFromLayer(layer, nodes, readZ = DEMUtils.FAST_READ_Z) {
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

    updateHorizonCullingPoint() {
        if (this.horizonCullingPoint) {
            this.getWorldPosition(this.horizonCullingPoint);
        }
    }
}

export default LabelBase;
