## Context

`WebGLComposer.ts` composes the color textures of a tile into its render target with a module-level `EffectComposer` shared by all layers, and a hard-coded `compositionPasses` list (`DotScreenPass`, disabled). `LayeredMaterial.updateLayersUniforms` calls `drawMap(renderTarget, tiles, renderer)`. `TiledGeometryLayer` owns the `renderTargetCache` and gives it to each tile material (`TiledGeometryLayer.js` `convert`). The GLSL-chunk custom effect (`ShaderChunk.customBodyColorLayer`, `colorLayerEffects.customEffect`) is no longer read by `color_layers_pars_fragment.glsl`: it is dead code and its example (`customColorLayerEffect.html`) does not work as documented.

## Goals / Non-Goals

**Goals:**
- Replace the chunk mechanism by a user-instantiated three.js `Pass` attached to the tile layer.
- Keep the existing off-screen composition and isolation between tiles.

**Non-Goals:**
- Several passes per layer, per-color-layer effects, effects on elevation.
- Changing `effect_type` 1 and 2.

## Decisions

- **Single `customPass` on `TiledGeometryLayer`** (not a list, not on `ColorLayer`): the layer already owns tile composition resources (`renderTargetCache`); the material reads it from the layer the same way. Alternative, a `compositionPasses` array with add/remove (previous archived proposal), was rejected: the request is explicitly one pass added on the tile layer.
- **Generic pass is a three.js `ShaderPass` with `CopyShader`**, user replaces `fragmentShader`; no new iTowns pass class. A user-provided fragment shader keeps the `tDiffuse` / `vUv` contract of `CopyShader`, documented in the API doc and example.
- **Pass transport**: the material receives a reference to its layer's pass (like `renderTargetCache`) and `drawMap` takes the pass as an argument instead of reading module state. The composer is rebuilt (passes: projection, custom, save) when the pass identity changes; with no enabled pass, the existing direct draw path stays (no extra copy).
- **Shared composer vs per layer**: keep one module-level composer (current behavior, one pass list change at a time) and swap the user pass in when the drawn layer differs. Simpler than one composer per layer; a per-layer composer is the fallback if swapping is costly or breaks buffer state.
- **Setter** `customPass` marks the layer's tile materials `layersNeedUpdate = true` and calls `notifyChange` equivalent as for other layer property changes, so the next update recomposes tiles.
- **Removal**: delete `customEffect`, the two `ShaderChunk` methods and chunks, the `ColorLayer` docs for effect type 3. Mention it as breaking in the changelog.

- **`ColorLayer.customPass`** (in addition to the tile layer one): the layer owns it and its `RasterTile` exposes it to the composition. The setter flags the materials of tiles displaying the layer (`layersNeedUpdate`), as `TiledGeometryLayer.customPass` does. Applying the pass on the source texture before projection was rejected: it would ignore the tile extent/CRS transform and run per source texture.
- **One projection pass, one projection method**: `GeographicProjectionPass` only projects ONE raster (its textures, transform material and output extent) into the bound target and knows nothing about layers, scratch buffers or the tile pass. `LayerBlendPass`, the `EffectComposer`, the `getLayerTargets` pool, `projectRaster` and `composeWithLayerPass` are removed. A single method, `projectLayer(renderer, raster, destination, customPass?)`, projects the rasters of a layer into a chosen destination:
  1. without an enabled layer `customPass`: `GeographicProjectionPass` draws the raster directly into the destination with the raster opacity;
  2. with an enabled layer `customPass`: the raster is projected into a scratch target, the pass renders that scratch into a second scratch target, and `GeographicProjectionPass` blends the pass output into the destination with the raster opacity. The pass is applied at the end of this method.
  `drawMap` clears the destination, calls `projectLayer` for each visible raster in layer order, then applies the enabled tile `customPass` from the composed imagery into the tile render target. With no enabled tile pass, the destination is the tile render target itself (no extra copy).
- **Orchestration location**: `drawMap` in `WebGLComposer.ts` calls `projectLayer`; the raster `customPass` is read from `RasterTile`.

## Risks / Trade-offs

- A layer pass costs an extra buffer and render per tile and per layer → only for layers that define one; direct path otherwise.
- Layer pass edge effects: a pass sampling neighbors sees only the layer on the tile extent (no neighbor tile data) → documented in the API doc.
- Pass lifecycle: the user owns the pass and its disposal; the layer never disposes it (like `SavePass` caveat in `WebGLComposer`). Document it.
- Pass resize: `EffectComposer.setSize` resizes passes; a user pass attached to the shared composer is resized with tile render target size → verify at implementation.
- Breaking removal of public API (`customEffect`, `ShaderChunk.custom*`) → noted in changelog; it was already non-functional.
