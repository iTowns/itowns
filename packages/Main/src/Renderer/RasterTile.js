import * as THREE from 'three';
import { ELEVATION_MODES } from 'Renderer/LayeredMaterial';
import LayerUpdateState from 'Layer/LayerUpdateState';
import { nextLevelToFetch } from 'Layer/LayerUpdateStrategy';
import handlingError from 'Process/handlerNodeError';
import { insertSignificantValuesFromParent, computeMinMaxElevation } from 'Parser/XbilParser';

export const EMPTY_TEXTURE_ZOOM = -1;

function materialCommandQueuePriorityFunction(material) {
    // We know that 'node' is visible because commands can only be
    // issued for visible nodes.
    // TODO: need priorization of displayed nodes
    // Then prefer displayed node over non-displayed one
    return material.visible ? 100 : 10;
}

function refinementCommandCancellationFn(cmd) {
    const { requester, view } = cmd;
    const { children }  = requester;

    const layerWasDeleted = !view.getLayerById(cmd.layer.id);

    if (cmd.layer.isElevationLayer) {
        requester.material.updateElevations();
    }

    return cmd.tile.state.hasFinished() ||
        !requester.visible ||
        !requester.material.visible ||
        !requester.parent ||
        children.find(c => c.visible) ||
        layerWasDeleted;
}

function buildCommand(tile, extentsSource, requester, view) {
    return {
        view,
        tile,
        layer: tile.layer,
        extentsSource: extentsSource.map(t => (tile.layer.source.hasData(t) ? t : undefined)),
        extentsDestination: tile.tiles,
        requester,
        priority: materialCommandQueuePriorityFunction(requester.material),
        earlyDropFunction: refinementCommandCancellationFn,
        partialLoading: true,
    };
}

const pitch = new THREE.Vector4();

function getIndiceWithPitch(i, pitch, w) {
    // Return corresponding indice in parent tile using pitch
    const currentX = (i % w) / w;  // normalized
    const currentY = Math.floor(i / w) / w; // normalized
    const newX = pitch.x + currentX * pitch.z;
    const newY = pitch.y + currentY * pitch.w;
    const newIndice = Math.floor(newY * w) * w + Math.floor(newX * w);
    return newIndice;
}

/**
 * A `RasterTile` is part of raster {@link Layer} data.
 * This part is a spatial subdivision of the extent of a layer.
 * In the `RasterTile`, The data are converted on three.js textures.
 * This `RasterTile` textures are assigned to a {@link LayeredMaterial}.
 * This material is applied on terrain (TileMesh).
 * The color textures are mapped to color the terrain.
 * The elevation textures are used to displace vertex terrain.
 *
 * @category Renderer
 */
export class RasterTile extends THREE.EventDispatcher {
    constructor(layer, tiles) {
        super();
        this.layer = layer;
        this.textures = [];
        this.tiles = tiles;
        this.mapTransforms = [];
        this.level = EMPTY_TEXTURE_ZOOM;
        this.needsUpdate = false;
        this.state = new LayerUpdateState();
        this.lowestLevelError = Infinity;

        this._handlerCBEvent = () => { this.needsUpdate = true; };
        layer.addEventListener('visible-property-changed', this._handlerCBEvent);
        layer.addEventListener('opacity-property-changed', this._handlerCBEvent);
    }

    get id() {
        return this.layer.id;
    }

    get opacity() {
        return this.layer.opacity;
    }

    get visible() {
        return this.layer.visible;
    }

    get maxLevel() {
        return this.tiles[0].zoom;
    }

    load(requester, view) {
        if (this.state.canTryUpdate()) {
            this.state.newTry();

            const nextLevel = nextLevelToFetch(this);

            const nextTiles = this.tiles.map(tile => tile.tiledExtentParent(nextLevel));

            const command = buildCommand(this, nextTiles, requester, view);

            return view.mainLoop.scheduler.execute(command).then((textures) => {
                this.setTextures(textures, requester);

                if (nextLevelToFetch(this) == this.level) {
                    this.state.noMoreUpdatePossible();
                } else {
                    this.state.success();
                }

                return textures;
            }, err =>
                handlingError(err, requester, this.layer, nextLevel, view, this.state));
        }

        return Promise.resolve();
    }

    hasData() {
        // to remove this.state.inError()
        return this.state.hasFinished() || this.level > EMPTY_TEXTURE_ZOOM;
    }

    getZoomDelta() {
        const currentLevel = this.level === EMPTY_TEXTURE_ZOOM ? 0 : this.level;
        const targetLevel = this.tiles[0].zoom;
        return targetLevel - currentLevel;
    }

    /**
     * Initializes this raster with the best textures of its parent raster,
     * cropped to its own extents.
     *
     * @param {RasterTile} [parent] The raster of the parent tile to inherit from.
     */
    initFromParent(parent) {
        if (!parent || parent.level <= this.level) {
            return;
        }

        const sortedParentTextures = this.sortBestParentTextures(parent.textures.filter(Boolean));
        this.tiles.forEach((childTile, index) => {
            const parentTexture = sortedParentTextures
                .find(texture => texture.extent && childTile.isInside(texture.extent));
            if (parentTexture) {
                this.setTexture(index, parentTexture, childTile.transformToParent(parentTexture.extent));
            }
        });

        if (nextLevelToFetch(this) <= this.level) {
            this.state.noMoreUpdatePossible();
        }
    }

    sortBestParentTextures(textures) {
        const sortByValidity = (a, b) => {
            if (a.isTexture === b.isTexture) {
                return 0;
            } else {
                return a.isTexture ? -1 : 1;
            }
        };
        const sortByZoom = (a, b) => b.extent.zoom - a.extent.zoom;

        return textures.toSorted((a, b) => sortByValidity(a, b) || sortByZoom(a, b));
    }

    disposeRedrawnTextures(newTextures) {
        const validTextureIndexes = newTextures
            .map((texture, index) => (this.shouldWriteTextureAtIndex(index, texture) ? index : -1))
            .filter(index => index !== -1);

        if (validTextureIndexes.length === newTextures.length) {
            // Dispose the whole tile when all textures are overwritten
            this.dispose(false);
        } else {
            this.disposeAtIndexes(validTextureIndexes);
        }
    }

    dispose(removeEvent = true) {
        if (removeEvent) {
            this.layer.removeEventListener('visible-property-changed', this._handlerCBEvent);
            this.layer.removeEventListener('opacity-property-changed', this._handlerCBEvent);
            // dispose all events
            this._listeners = {};
        }
        // TODO: WARNING  verify if textures to dispose aren't attached with ancestor
        // Dispose all textures
        this.disposeAtIndexes(this.textures.keys());
        this.textures = [];
        this.mapTransforms = [];
        this.level = EMPTY_TEXTURE_ZOOM;
    }

    disposeAtIndexes(indexes) {
        for (const index of indexes) {
            const texture = this.textures[index];
            if (texture && texture.isTexture) {
                texture.dispose();
            }
        }
        this.needsUpdate = true;
    }

    setTexture(index, texture, mapTransform) {
        if (texture && this.shouldWriteTextureAtIndex(index, texture)) {
            this.level = texture.extent ? texture.extent.zoom : this.level;
            this.textures[index] = texture;
            this.mapTransforms[index] = mapTransform;
            this.needsUpdate = true;
            return texture;
        }
    }

    setTextures(textures) {
        this.disposeRedrawnTextures(textures);
        for (let i = 0, il = textures.length; i < il; ++i) {
            if (textures[i]) {
                this.setTexture(i, textures[i], this.tiles[i].transformToParent(textures[i].extent));
            }
        }
    }

    shouldWriteTextureAtIndex(index, texture) {
        // Do not apply noData texture if current texture is valid
        return !this.textures[index] || (texture && texture.isTexture);
    }
}
/**
 * @category Renderer
 */

export class RasterColorTile extends RasterTile {
    get effect_type() {
        return this.layer.effect_type;
    }
    get effect_parameter() {
        return this.layer.effect_parameter;
    }
    get transparent() {
        return this.layer.transparent;
    }
}
/**
 * @category Renderer
 */

export class RasterElevationTile extends RasterTile {
    constructor(layer, tiles) {
        super(layer, tiles);

        this.isRasterElevationTile = true;

        const defaultEle = {
            bias: 0,
            mode: ELEVATION_MODES.DATA,
            zmin: -Infinity,
            zmax: Infinity,
        };

        this.scaleFactor = 1.0;

        // Define elevation properties
        if (layer.useRgbaTextureElevation) {
            defaultEle.mode = ELEVATION_MODES.RGBA;
            defaultEle.zmax = 5000;
            throw new Error('Restore this feature');
        } else if (layer.useColorTextureElevation) {
            this.scaleFactor = layer.colorTextureElevationMaxZ - layer.colorTextureElevationMinZ;
            defaultEle.mode = ELEVATION_MODES.COLOR;
            defaultEle.bias = layer.colorTextureElevationMinZ;
            this.min = this.layer.colorTextureElevationMinZ;
            this.max = this.layer.colorTextureElevationMaxZ;
        } else {
            this.min = 0;
            this.max = 0;
        }
        this.bias = layer.bias ?? defaultEle.bias;
        this.mode = layer.mode ?? defaultEle.mode;
        this.zmin = layer.zmin ?? defaultEle.zmin;
        this.zmax = layer.zmax ?? defaultEle.zmax;

        layer.addEventListener('scale-property-changed', this._handlerCBEvent);
    }

    get scale() {
        return this.layer.scale * this.scaleFactor;
    }

    dispose(removeEvent) {
        super.dispose(removeEvent);
        if (removeEvent) {
            this.layer.removeEventListener('scale-property-changed', this._handlerCBEvent);
        }
    }

    initFromParent(parent) {
        const currentLevel = this.level;

        super.initFromParent(parent);

        if (nextLevelToFetch(this) < this.level) {
            this.state.noMoreUpdatePossible();
        }

        this.updateMinMaxElevation();

        if (currentLevel !== this.level) {
            this.dispatchEvent({ type: 'rasterElevationLevelChanged', node: this });
        }
    }

    /**
     * @param {THREE.Texture[]} textures - The new elevation textures.
     * @param {TileMesh} [node] - The node owning this raster tile. Its other
     * elevation layers are used to fill no-data values when this layer has no
     * parent data yet.
     */
    setTextures(textures, node) {
        const anyValidTexture = textures.find(texture => texture != null);
        if (!anyValidTexture) {
            return;
        }
        const currentLevel = this.level;

        this.replaceNoDataValueFromTexture(anyValidTexture, node);
        super.setTextures(textures);
        this.updateMinMaxElevation();
        if (currentLevel !== this.level) {
            this.dispatchEvent({ type: 'rasterElevationLevelChanged', node: this });
        }
    }

    /**
     * @param {Layer} layer The elevation layer providing noDataValue, zmin and zmax.
     * @param {THREE.Texture} texture The parent elevation texture.
     * @param {THREE.Matrix3} mapTransform The crop of the texture to parse.
     * @returns {{min: number, max: number}} The minimum and maximum elevation.
     */
    static updateMinMaxElevation(layer, texture, mapTransform) {
        return computeMinMaxElevation(texture, mapTransform, {
            noDataValue: layer.noDataValue,
            zmin: layer.zmin,
            zmax: layer.zmax,
        });
    }

    updateMinMaxElevation() {
        const firstValidIndex = this.textures.findIndex(texture => texture?.isTexture);
        if (firstValidIndex !== -1 && !this.layer.useColorTextureElevation) {
            const { min, max } = RasterElevationTile.updateMinMaxElevation(
                this.layer,
                this.textures[firstValidIndex],
                this.mapTransforms[firstValidIndex]);
            if (this.min != min || this.max != max) {
                this.min = Number.isFinite(min) ? min : this.min;
                this.max = Number.isFinite(max) ? max : this.max;
            }
        }
    }

    replaceNoDataValueFromTexture(texture, node) {
        const nodatavalue = this.layer.noDataValue;
        if (nodatavalue == undefined) {
            return;
        }

        // replace no data value with:
        // - parent texture value
        // - the data of the most detailed other elevation layer
        // - 0 (if no significant value found).
        const fallbackTextures = (node?.material?.elevationTiles ?? [])
            .filter(t => t !== this && t.visible && t.hasData())
            .sort((a, b) => b.level - a.level)
            .flatMap(t => t.textures);

        const parentTexture =
            findValidTexture(this.textures, texture)
            ?? findValidTexture(fallbackTextures, texture);

        const parentDataElevation = parentTexture && parentTexture.image && parentTexture.image.data;
        const dataElevation = texture.image && texture.image.data;

        if (dataElevation) {
            insertSignificantValuesFromParent(
                dataElevation,
                parentDataElevation && dataParent(texture, parentTexture, parentDataElevation, pitch),
                nodatavalue,
            );
        }
    }
}

function findValidTexture(textures, texture) {
    return textures.find(t => t?.isTexture && texture.extent.isInside(t.extent));
}

function dataParent(texture, parentTexture, parentDataElevation, pitch) {
    texture.extent.offsetToParent(parentTexture.extent, pitch);
    return i => parentDataElevation[getIndiceWithPitch(i, pitch, 256)];
}
