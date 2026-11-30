# Proposal

## Why

In `examples/source_file_geojson_raster.html`, the globe shows imagery only around the two GeoJSON departments: every color layer, including the `Ortho` WMTS layer, is cropped to the area covered by the vector data. Hiding both vector `ColorLayer`s restores the imagery everywhere. This is a regression of the "one color map" refactor of `LayeredMaterial` (commit `1c771f31`), which composes all visible color layers of a tile into a single render target.

The cause, found by reading the composition path:

- `updateLayersUniforms` (`LayeredMaterial.ts`) returns without composing when any visible color raster of the tile has no texture (`tiles.find(tile => tile.textures.length == 0)`). A `FileSource` has an extent limited to its data, and `ColorLayer` sets `noTextureParentOutsideLimit` for file sources, so tiles outside the GeoJSON extent never get a vector texture, neither loaded nor inherited. On these tiles no layer is composed at all. Before the refactor, rasters without texture were skipped and the other layers were drawn.
- `GeographicProjectionPass.render` (`WebGLComposer.ts`) chooses one transform material from `this.tiles[0].layer.crs` and uses it for the textures of every layer. In this example `Ortho` is first and in EPSG:3857, while the vector layers are in EPSG:4326: the vector textures go through the Web Mercator to WGS84 transform, which computes uvs far outside `[0, 1]` and discards them, except on very small tiles where the optimized crop material is used. Once the first issue is fixed, the vector layers would therefore not display correctly on the globe.
- With the same early return, a tile with no visible color layer left to compose (all hidden, or none loaded yet) keeps showing its previous composite instead of no imagery.

## What Changes

- The composition of a tile draws every visible color layer that has at least one texture, in the configured order, and skips the layers without texture, whether they are still loading or have no data on the tile. A layer without data no longer prevents the other layers from being displayed.
- Each layer's textures are projected from that layer's own CRS to the tile CRS. Layers with different CRS (for instance an EPSG:3857 WMTS layer and an EPSG:4326 vector layer on a globe) can be composed on the same tile.
- A layer whose CRS has no supported transform to the tile CRS is skipped, without affecting the other layers.
- When no visible color layer of a tile has a texture, the composite is cleared: the tile shows its base color, not a stale composite.
- The composite starts from a fully transparent image, independent of the view renderer's clear color and alpha (opaque `0x030508` by default, changed by the sky on globes). Areas that no layer covers, such as the transparent parts of a vector layer drawn alone, show the tile's base color.
- Semi-transparent imagery drawn without an opaque layer below it (for instance a vector fill with opacity 0.5 when Ortho is hidden) is blended once with the tile's base color, not darkened: the transform materials blend premultiplied colors (as three.js does with `material.premultipliedAlpha`), drawing transparent layers' premultiplied textures as is and premultiplying the others, and the tile shader un-premultiplies the composite before mixing it with the base color. The same fix restores semi-transparent fills over opaque layers (they were drawn with alpha applied twice).
- Out of scope (observed during the investigation):
  - `TiledGeometryLayer.update` sets `layersNeedUpdate` on every visible node at each update, so composites are redrawn even when nothing changed. This is a performance question, separate from this bug.
  - `LayeredMaterial.setColorTileIds` keeps a reference to the tile layer's `colorLayersOrder` array, and `removeTile` splices it in place.
  - Supporting more CRS pairs than the existing ones (same CRS, EPSG:3857 to EPSG:4326).

## Capabilities

### New Capabilities

- `terrain-color-composition`: how the visible color layers of a terrain tile are composed into the tile's imagery: which layers are drawn, in which order, how each one is projected to the tile CRS, and what the tile shows when there is nothing to draw.

### Modified Capabilities

None. The new capability restores the behavior expected by the `terrain-raster-inheritance` requirement "Color layer without data on the child extent", without changing it.

## Impact

- `packages/Main/src/Renderer/LayeredMaterial.ts`: `updateLayersUniforms` no longer aborts when a visible color raster has no texture; it composes the rasters that have textures, and an empty list.
- `packages/Main/src/Renderer/WebGLComposer.ts`: `GeographicProjectionPass` clears its target to transparent first, restoring the renderer clear state, then selects the transform material per raster from the raster's layer CRS; an empty raster list only clears.
- `packages/Main/src/Renderer/GeographicTransformMaterials.js` and `Shader/geoTransformFS.glsl`: the transform materials use `premultipliedAlpha` blending; a `premultipliedTexture` uniform, set from `texture.premultiplyAlpha`, tells the shader whether the texture must be premultiplied before blending.
- `packages/Main/src/Renderer/Shader/TileFS.glsl`: the composite, premultiplied by alpha, is un-premultiplied before being mixed with the tile base color.
- Tests in `packages/Main/test/unit/layeredmaterial.js` and `packages/Main/test/unit/webglcomposer.js`; optionally an assertion in `test/functional/source_file_geojson_raster.js`.
- No public API change.
