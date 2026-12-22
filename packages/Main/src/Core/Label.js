import LabelBase from 'Core/LabelBase';

/**
 * @import Style from 'Core/Style'
 */

let rect;

// set it once
let STYLE_TRANSFORM = '';
if (typeof document !== 'undefined') {
    if (document.documentElement.style.transform !== undefined) {
        STYLE_TRANSFORM = 'transform';
    } else if (document.documentElement.style.webkitTransform !== undefined) {
        STYLE_TRANSFORM = 'webkitTransform';
    } else if (document.documentElement.style.mozTransform !== undefined) {
        STYLE_TRANSFORM = 'mozTransform';
    } else if (document.documentElement.style.oTransform !== undefined) {
        STYLE_TRANSFORM = 'oTransform';
    } else {
        STYLE_TRANSFORM = 'transform';
    }
}

/**
 * An object that handles the display of a text and/or an icon, linked to a 3D
 * position. The content of the `Label` is managed through a DOM object, in a
 * `<div>` handled by the `Label2DRenderer`.
 *
 * @extends LabelBase
 *
 * @property {Element} content - The DOM object that contains the content of the
 * label. The style and the position are applied on this object. All labels
 * contain the `itowns-label` class, as well as a specific class related to the
 * layer linked to it: `itowns-label-[layer-id]` (replace `[layer-id]` by the
 * correct string).
 * @category Base
 */
class Label extends LabelBase {
    /**
     * @param {Element|string} content - The content; can be a
     * string, with or without HTML tags in it, or it can be an Element.
     * @param {Coordinates} coordinates - The world coordinates, where to place
     * the Label.
     * @param {Style} style - The style to apply to the content. Once the style
     * is applied, it cannot be changed directly. However, if it really needed,
     * it can be accessed through `label.content.style`, but it is highly
     * discouraged to do so.
     */
    constructor(content = '', coordinates, style = {}) {
        if (arguments.length > 3) {
            console.warn('Deprecated argument sprites in Label constructor. Sprites must be configured in style argument.');
        }

        super(coordinates, style);

        let _visible = this.visible;
        // can't do an ES6 setter/getter here
        Object.defineProperty(this, 'visible', {
            set(v) {
                if (v != _visible) { // avoid changing the style
                    _visible = v;
                    this.content.style.display = v ? 'block' : 'none';
                    // TODO: add smooth transition for fade in/out
                }
            },
            get() {
                return _visible;
            },
        });

        if (typeof content === 'string') {
            this.content = document.createElement('div');
            this.content.textContent = style.text.field;
        } else {
            this.content = content.cloneNode(true);
        }

        this.content.classList.add('itowns-label');
        this.content.style.userSelect = 'none';
        this.content.style.position = 'absolute';

        if (style.isStyle && typeof content === 'string') {
            if (style.text.haloWidth > 0) {
                this.content.classList.add('itowns-stroke-single');
            }
            style.applyToHTML(this.content)
                .then((icon) => {
                    if (icon) { // Not sure if that test is needed...
                        this.icon = icon;
                    }
                });
        }
    }

    updateCSSPosition() {
        // translate all content according to its given anchor
        this.content.style[STYLE_TRANSFORM] = `translate(${
            this.projectedPosition.x + this.offset.left
        }px, ${
            this.projectedPosition.y + this.offset.top
        }px)`;

        // translate possible icon inside content to cancel anchoring on it, so that it can later be positioned
        // according to its own anchor
        if (this.icon) {
            this.icon.style[STYLE_TRANSFORM] = `translate(${-this.offset.left}px, ${-this.offset.top}px)`;
        }
    }

    /**
     * Updates the screen dimensions of the label, using
     * `getBoundingClientRect`.  It updates `width` and `height` property of the
     * label, and the boundaries.
     */
    initDimensions() {
        if (!this.offset) {
            rect = this.content.getBoundingClientRect();
            this.setDimensions(Math.round(rect.width), Math.round(rect.height));

            if (this.icon) {
                rect = this.icon.getBoundingClientRect();
                this.iconOffset = {
                    left: Math.floor(rect.x),
                    top: Math.floor(rect.y),
                    right: Math.ceil(rect.x + rect.width),
                    bottom: Math.ceil(rect.y + rect.height),
                };
            }
        }
    }
}

export default Label;
