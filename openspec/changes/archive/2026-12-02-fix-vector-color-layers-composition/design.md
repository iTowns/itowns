# Design

## Context

See proposal.md (Why) for the symptom and its causes.

The color imagery of a tile is composed on demand, in `TileMesh.onBeforeRender`, when `material.layersNeedUpdate` is set:

1. `LayeredMaterial.updateLayersUniforms(renderer, extent)` keeps the visible color rasters with an opacity above 0, sorts them by `colorTileIds` (the tile layer's `colorLayersOrder`), then calls the module function `updateLayersUniforms`.
2. That function returns early when the list is empty or when one raster has `textures.length == 0`, leaving `uniforms.map` unchanged. Otherwise it gets or creates the tile render target (cached by extent in `RenderTargetCache`) and calls `drawMap`.
3. `drawMap` (`WebGLComposer.ts`) runs `GeographicProjectionPass`, which chooses one material with `getGeographicTransformMaterial(tiles[0].layer.crs, outputExtent)`, clears the target with the renderer's clear state if a material was found, then draws every texture of every visible raster with that material.
4. `TileFS.glsl` mixes the tile `diffuse` color with the composite by its alpha: `mix(diffuse, color.rgb, color.a)`.

Observed facts that shape the approach:

- `layer.crs` of a color layer is set by `View._preprocessLayer`: the source CRS when the tile layer supports it as a tile matrix set (EPSG:3857 for the `Ortho` WMTS layer on a globe), else the tile layer CRS (EPSG:4326 for the GeoJSON layers). Vector textures produced by `textureConverter` carry the destination tile as `extent`, in `layer.crs`.
- `ColorLayer` sets `noTextureParentOutsideLimit` for file sources, and `RasterLayer.addRasterTile` marks the raster `noMoreUpdatePossible` when the source has no data on the tile. Such a raster is finished, `hasData()` returns true, and it has no texture for the life of the tile.
- `c3DEngine` sets the clear color to `0x030508` with alpha 1, and `SimpleSky` changes it with the altitude. The composite therefore starts opaque, with the view background color.
- A null `map` sampler is bound by three.js to an empty texture, which samples as opaque black: setting the uniform to `null` does not show `diffuse`.
- Rasters only change through `RasterLayer.update` (which sets `layersNeedUpdate` after a load) and `TiledGeometryLayer.update` (which sets it for every updated node), so a tile is recomposed when a layer receives its imagery or is shown again.

## Goals / Non-Goals

**Goals:**
- Compose the rasters that have imagery, ignore the others, keep the configured order.
- Select the transform material per raster, from that raster's layer CRS.
- Make the composite independent of the view's clear state, and always written when the tile needs an update, including with nothing to draw.
- Keep the existing data flow: `LayeredMaterial` decides what to compose, `WebGLComposer` draws it.

**Non-Goals:**
- Reducing how often composites are redrawn (`layersNeedUpdate` set at each update).
- New CRS transforms, or changes to the projection performed by the transform materials and `geoTransformFS.glsl` (only their alpha handling changes, D4).
- Changes to raster loading, inheritance or `noTextureParentOutsideLimit`.
- Composing the effects passes differently (`terrain-imagery-effects` is unchanged: they apply to whatever the projection pass produces).

## Decisions

### D1. Filter rasters by available textures instead of aborting

In `LayeredMaterial.updateLayersUniforms`, the color rasters passed to the composition are those that are visible, with an opacity above 0, and that hold at least one texture (`textures.some(Boolean)`), sorted by `colorTileIds` as today. The module `updateLayersUniforms` no longer returns early on an empty list or on a raster without texture; it only returns when there is no `renderTargetCache`.

- Alternative: keep waiting until every visible raster has a texture. Rejected: a raster without data on the tile never gets one, which is the bug; and inheritance already gives tiles progressive imagery, as before the refactor where rasters without texture were skipped.
- Alternative: filter with `RasterTile.hasData()`. Rejected: it is true for a finished raster without texture, which is exactly the case to skip.

### D2. One transform material per raster

`GeographicProjectionPass.render` clears the target once, then for each raster selects `getGeographicTransformMaterial(raster.layer.crs, outputExtent)`. When a material is found, it sets the output extent, the opacity and the quad material, then draws the raster's textures; otherwise it skips that raster. Drawing order is the raster order, so layers with different CRS stay correctly stacked. The pass does not filter rasters by visibility: `drawMap` receives the rasters already selected by `LayeredMaterial.updateLayersUniforms` (D1), its only caller.

- Alternative: group rasters by CRS and draw each group with one material. Rejected: it would change the stacking order when CRS alternate, for a negligible saving (`setOutputExtent` is a few multiplications).
- Alternative: one material handling every CRS through a uniform. Rejected: the transforms are selected by shader defines; this is a larger refactor of `GeographicTransformMaterials`, not needed for this fix.

### D3. Transparent clear, whatever the renderer state

The pass clears its target with color `(0, 0, 0)` and alpha 0, saving the renderer clear color and alpha before and restoring them after, as `Picking.js` does for its alpha. The clear is no longer conditioned on finding a material, so an empty raster list (D1) yields a transparent composite, and `TileFS` displays `diffuse`.

- Alternative: set `uniforms.map` to `null` when there is nothing to compose. Rejected: three.js samples a null `sampler2D` as opaque black, and toggling the `USE_MAP` define would recompile the tile program.
- Alternative: keep the renderer clear state. Rejected: the composite would depend on the sky color and the view background, and transparent vector layers would never show the tile base color.

### D4. Premultiplied composite, as three.js does, un-premultiplied once in the tile shader

Transparent layers have textures uploaded with `premultiplyAlpha` (`textureConverter.js` sets it from `layer.transparent`), and the composite's normal blending multiplies by alpha again: a fill with opacity 0.5 was stored as `fill * 0.25`. Before the one-color-map refactor, `color_layers_pars_fragment.glsl` divided such textures by alpha.

three.js handles premultiplied alpha with two independent flags: `Texture.premultiplyAlpha` only sets `UNPACK_PREMULTIPLY_ALPHA_WEBGL` at upload (no shader compensation), and `Material.premultipliedAlpha` switches `NormalBlending` from `(SRC_ALPHA, ONE_MINUS_SRC_ALPHA)` to `(ONE, ONE_MINUS_SRC_ALPHA)` and defines `PREMULTIPLIED_ALPHA` for the `premultiplied_alpha_fragment` chunk (`gl_FragColor.rgb *= gl_FragColor.a`, used by `PointsFS.glsl`). The pipeline multiplies by alpha, never divides. The transform materials follow it: they set `premultipliedAlpha: true`, and `geoTransformFS.glsl` (used by every transform material) outputs premultiplied colors. `GeographicTransformMaterial.setTexture` sets a `premultipliedTexture` uniform from `texture.premultiplyAlpha`; when it is false the shader multiplies rgb by alpha, otherwise the texel is used as is; the whole color is then multiplied by the layer opacity. The chunk itself is not included: it would require dividing premultiplied textures first.

Each draw is then a premultiplied "over" on a transparent clear, so the composite holds rgb premultiplied by alpha. `TileFS` mixed it with `diffuse` by alpha again (`mix(diffuse, color.rgb, color.a)`), so a fill with opacity 0.5 drawn without an opaque layer below gave `diffuse * 0.5 + fill * 0.25`: a dark, greyish fill (observed on the Ariège layer with Ortho hidden). `TileFS` now divides `color.rgb` by `color.a` when alpha is above 0, before `sRGBTransferEOTF` and the mix, giving `diffuse * 0.5 + fill * 0.5` as before the one-color-map refactor. Opaque texels (alpha 1) are unchanged. This is the only division of the pipeline; there is no shared GLSL left to factor between `TileFS` and `geoTransformFS`.

- Alternative: un-premultiply premultiplied textures in `geoTransformFS` and keep straight blending. Rejected: it gives the same composite with an extra lossy division per texel, and diverges from the three.js convention.
- Alternative: keep the mix and blend the premultiplied composite as `color.rgb + diffuse * (1 - color.a)`. Rejected: `sRGBTransferEOTF` is not linear, so it must be applied to straight colors, not premultiplied ones. Composing in linear space (sRGB render target or float target) would remove that division, but changes the target format and memory; out of scope.

## Risks / Trade-offs

- [Tiles now display a partial composite while a layer loads, and are recomposed when it arrives] → This is the pre-refactor behavior; the recomposition is already triggered by `RasterLayer.update`.
- [Un-premultiplying an 8-bit composite in `TileFS` loses precision for very low alpha] → Those texels are almost fully covered by the base color, so the error is not visible. The transform materials no longer divide, so premultiplied textures reach the composite without loss.
- [The view background no longer shows through areas without imagery] → Those areas show the tile base color, as before the one-color-map refactor.
- [`getGeographicTransformMaterial` logs for each unsupported raster at each composition] → Unchanged from today, where it already logs per composition; no new CRS pair is introduced.

## Migration Plan

No public API change and no migration. Rollback: revert the changes to `LayeredMaterial.ts`, `WebGLComposer.ts`, `GeographicTransformMaterials.js`, `geoTransformFS.glsl` and `TileFS.glsl`.
