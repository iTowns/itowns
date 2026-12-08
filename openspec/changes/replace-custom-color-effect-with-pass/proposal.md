# Proposal

## Why

The custom color effect (`colorLayerEffects.customEffect`) relies on GLSL chunks (`ShaderChunk.customBodyColorLayer` / `customHeaderColorLayer`) injected in the layer material. This global, string-based mechanism is inherited from the old per-layer shader, no longer used by `color_layers_pars_fragment.glsl` (tiles are now composed in `WebGLComposer` and the chunks are never read), and it conflicts with the pass-based effects of tile composition (`DotScreenPass`). A custom effect should be a regular three.js `Pass` the user instantiates and attaches either to a color layer (that layer only) or to the tile layer (whole composited tile).

## What Changes

- Add a `customPass` property on `TiledGeometryLayer` (so `GlobeLayer` and `PlanarLayer`): a single three.js `Pass` applied to the composited color imagery of every tile of that layer. Users can set or clear it (`null`); nothing else about the composition is configurable.
- Add a `customPass` property on `ColorLayer`: a single three.js `Pass` applied to the imagery of that color layer only, before it is blended with the other layers (its opacity is kept). Both `customPass` can coexist; the tile layer pass applies after the blending.
- The user instantiates a generic pass (for example a `ShaderPass` built on `CopyShader`) and only provides its fragment shader.
- Remove the global, hard-coded `compositionPasses` / `DotScreenPass` from `WebGLComposer.ts`; the dot screen becomes an example usage of `customPass`.
- **BREAKING**: remove `colorLayerEffects.customEffect`, `ShaderChunk.customBodyColorLayer`, `ShaderChunk.customHeaderColorLayer` and the `custom_body_colorLayer` / `custom_header_colorLayer` chunks. `effect_type` values `0`-`2` and `effect_parameter` are unchanged.
- Rewrite the `customColorLayerEffect` example (edge detection) with a pass whose fragment shader does the Sobel filter. The example sets the pass on a single color layer through `ColorLayer.customPass`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terrain-imagery-effects`: the effect is a single user-provided pass set on the tile layer (`customPass`) instead of passes hard-coded in `WebGLComposer`.

## Impact

- `packages/Main/src/Renderer/WebGLComposer.ts`: `drawMap` takes the pass to apply; hard-coded `dotScreenPass` / `compositionPasses` removed; composer rebuilt when the pass changes.
- `packages/Main/src/Renderer/LayeredMaterial.ts`: remove `customEffect`; pass the layer's `customPass` to `drawMap`.
- `packages/Main/src/Layer/ColorLayer.js`, `packages/Main/src/Renderer/RasterTile.js`: `customPass` property and its transport to the composition (setter re-composes the tiles displaying the layer).
- `packages/Main/src/Renderer/WebGLComposer.ts`: `GeographicProjectionPass` projects a single raster; `projectLayer` projects a layer's rasters into a chosen destination and applies the layer `customPass` at its end; `drawMap` calls `projectLayer` per raster, then the tile pass.
- `packages/Main/src/Layer/TiledGeometryLayer.js`: `customPass` property (setter marks tiles for re-composition), documented with an example.
- `packages/Main/src/Renderer/Shader/ShaderChunk.js`, `packages/Main/src/Layer/ColorLayer.js` (docs): remove custom effect chunks and docs.
- `examples/customColorLayerEffect.html`, `examples/effects_postprocessing.html` (if it relates), `changelog`/migration note.
- Public API: breaking removal described above, new `customPass` property.
