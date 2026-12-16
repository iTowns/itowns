import * as THREE from 'three';
import { ELEVATION_MODES } from 'Renderer/LayeredMaterial';
import LayerUpdateState from 'Layer/LayerUpdateState';
import { nextLevelToFetch } from 'Layer/LayerUpdateStrategy';
import handlingError from 'Process/handlerNodeError';
import { insertSignificantValuesFromParent, computeMinMaxElevation } from 'Parser/XbilParser';

export const EMPTY_TEXTURE_ZOOM = -1;

const boundingSphereCenter = new THREE.Vector3();
const subdivisionVector = new THREE.Vector3();

function materialCommandQueuePriorityFunction(material, requester, view) {
    const basePriority = material.visible ? 100000 : 10000;
    const camera3D = view?.camera?.camera3D;
    if (!camera3D || !requester?.boundingSphere) {
        return basePriority;
    }

    subdivisionVector.setFromMatrixScale(requester.matrixWorld);
    boundingSphereCenter.copy(requester.boundingSphere.center).applyMatrix4(requester.matrixWorld);
    const distance = Math.max(
        0.0,
        camera3D.position.distanceTo(boundingSphereCenter) - requester.boundingSphere.radius * subdivisionVector.x);

    return basePriority / (distance + 1.0);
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
        priority: materialCommandQueuePriorityFunction(requester.material, requester, view),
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
        this.crs = layer.parent.tileMatrixSets.indexOf(layer.crs);
        if (this.crs == -1) {
            console.error('Unknown crs:', layer.crs);
        }

        this.textures = [];
        this.tiles = tiles;
        this.offsetScales = [];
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

    initFromParent(parent) {
        if (parent && parent.level > this.level) {
            let index = 0;
            const sortedParentTextures = this.sortBestParentTextures(parent.textures);
            for (const childExtent of this.tiles) {
                const matchingParentTexture = sortedParentTextures
                    .find(parentTexture => parentTexture && childExtent.isInside(parentTexture.extent));
                if (matchingParentTexture) {
                    this.setTexture(index++, matchingParentTexture,
                        childExtent.offsetToParent(matchingParentTexture.extent));
                }
            }

            if (nextLevelToFetch(this) == this.level) {
                this.state.noMoreUpdatePossible();
            }

            if (__DEBUG__) {
                if (index != this.tiles.length) {
                    console.error(`non-coherent result ${index} vs ${this.tiles.length}.`, this.tiles);
                }
            }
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
        this.offsetScales = [];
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

    setTexture(index, texture, offsetScale) {
        if (texture && this.shouldWriteTextureAtIndex(index, texture)) {
            this.level = texture.extent ? texture.extent.zoom : this.level;
            this.textures[index] = texture;
            this.offsetScales[index] = offsetScale;
            this.needsUpdate = true;
            return texture;
        }
    }

    setTextures(textures) {
        this.disposeRedrawnTextures(textures);
        for (let i = 0, il = textures.length; i < il; ++i) {
            if (textures[i]) {
                this.setTexture(i, textures[i], this.tiles[i].offsetToParent(textures[i].extent));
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

    updateMinMaxElevation() {
        const firstValidIndex = this.textures.findIndex(texture => texture?.isTexture);
        if (firstValidIndex !== -1 && !this.layer.useColorTextureElevation) {
            const { min, max } = computeMinMaxElevation(
                this.textures[firstValidIndex],
                this.offsetScales[firstValidIndex],
                {
                    noDataValue: this.layer.noDataValue,
                    zmin: this.layer.zmin,
                    zmax: this.layer.zmax,
                });
            if (this.min != min || this.max != max) {
                this.min = isNaN(min) ? this.min : min;
                this.max = isNaN(max) ? this.max : max;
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
