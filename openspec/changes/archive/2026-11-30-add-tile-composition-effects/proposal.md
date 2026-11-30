# Proposal

## Why

Each terrain tile composes the textures of its visible color layers into its own render target (`drawMap` in `WebGLComposer.ts`). There is no way to apply an effect to this composited imagery. A first attempt adds a `DotScreenPass` to the module's `EffectComposer`, but the pass draws on the screen instead of in the tile's render target. This happens because `EffectComposer.renderToScreen` defaults to `true`. Even without that, the composer's read and write buffers are left swapped between tiles, so an effect would write into the scratch buffer or into the previous tile's render target.

## What Changes

- Add composition effects to `TiledGeometryLayer` (globe and planar): a list of three.js post-processing passes (`Pass`, for example `ShaderPass` or `DotScreenPass`), applied in order to the composited imagery of every tile of that layer, after all color textures are drawn.
- Configure them with a `compositionPasses` option in the layer config, and change them at runtime with `addCompositionPass(pass)` and `removeCompositionPass(pass)`. A change marks the layer's tiles for re-composition at the next view update (`view.notifyChange()`, as for other layer properties).
- Keep a single three.js `EffectComposer`, shared by all tile layers; each draw uses the passes of the tile layer being composed. Effects are never drawn on the screen, and each tile's composition starts from a clean buffer state, so no other tile's render target is written. The final result lands in the tile's render target.
- Without any effect, the composition is unchanged: the color textures are drawn directly into the tile's render target, with no extra copy.
- Remove the hard-coded `dotPass` from `WebGLComposer.ts`; a dot screen effect becomes an example of the new API.

## Capabilities

### New Capabilities

- `terrain-imagery-effects`: effects applied to the composited color imagery of terrain tiles, including where they apply, their order, their isolation between tiles and layers, and their runtime update.

### Modified Capabilities

None. `terrain-raster-inheritance` is unchanged: inherited imagery is composed like any imagery and gets the same effects.

## Impact

- `packages/Main/src/Renderer/WebGLComposer.ts`: shared composer with the passes of the composed layer, off-screen rendering, buffer reset per tile, final output into the tile render target, explicit output extent for the geographic projection pass; `dotPass` removed.
- `packages/Main/src/Renderer/LayeredMaterial.ts`: `drawMap` receives the composer of the material's tile layer.
- `packages/Main/src/Layer/TiledGeometryLayer.js`: `compositionPasses` option, `addCompositionPass` / `removeCompositionPass`, composer creation and disposal.
- Public API: new option and methods on `TiledGeometryLayer` (and therefore `GlobeLayer` and `PlanarLayer`), documented with an example. No breaking change.
- Tests in `packages/Main/test/unit`; a new example in `examples/`.
