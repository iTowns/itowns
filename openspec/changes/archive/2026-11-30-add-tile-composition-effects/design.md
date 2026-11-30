# Design

## Context

See `proposal.md` for the motivation. Current composition (`WebGLComposer.ts`):

```
LayeredMaterial.updateLayersUniforms
  -> updateLayersUniforms: render target per tile extent (RenderTargetCache, 256x256)
  -> drawMap(renderTarget, tiles, renderer)
       module-level EffectComposer, created with the FIRST tile's render target
         renderTarget1 = that tile RT, renderTarget2 = clone (scratch)
       next calls: renderTarget1 = writeBuffer = tile RT   (readBuffer not reset)
       passes: geographicProjectionPass (needsSwap) [+ dotPass]
```

Observed problems with `dotPass` added:
- `EffectComposer.renderToScreen` is `true` by default: the last enabled pass gets `renderToScreen = true` and `DotScreenPass` calls `setRenderTarget(null)`, so it draws on the screen.
- After `geographicProjectionPass` swaps, `readBuffer` is the tile RT and `writeBuffer` is the other buffer: the effect output never lands in the tile RT. Since `readBuffer` is never reset, on later calls `writeBuffer` is the previous tile's RT, which the effect would overwrite.
- `geographicProjectionPass` reads the output extent from `writeBuffer.texture.extent`, so it can only write into a tile RT.

Constraints:
- `material.layer` is the `TiledGeometryLayer` (`ReferLayerProperties`); `TiledGeometryLayer.convert` already assigns the layer's `renderTargetCache` to each tile material.
- Layer property changes are followed by `view.notifyChange()` from the application (`Layer.js` documentation); a layer does not request frames itself.
- three.js `Pass` contract: `render(renderer, writeBuffer, readBuffer)`; it writes into `writeBuffer` unless `renderToScreen` is set.

## Goals / Non-Goals

**Goals:**
- Effects configured per tile layer, written only into the tile RT, with no cross-tile state.
- No cost when there is no effect.

**Non-Goals:**
- Per color layer effects (before blending), which belong to the color layer `Style`.
- Effects on elevation textures.
- Replacing `EffectComposer` with a custom pipeline.

## Decisions

### D1. One shared `EffectComposer`, passes owned by each `TiledGeometryLayer`

`WebGLComposer.ts` keeps a single module-level `EffectComposer` (with the module-level geographic projection and copy passes), shared by all tile layers and views. Each `TiledGeometryLayer` owns its `compositionPasses` array and assigns the same array to each tile material in `convert()`, as for `renderTargetCache`. `LayeredMaterial` calls `drawMap(renderTarget, tiles, renderer, this.compositionPasses)`. On each draw with passes, the composer's pass list is rebuilt from the passes of the layer being composed (`addPass` also sizes them), so a layer never gets another layer's effects. A material without passes (default, unit tests) gets the direct draw.

- Alternative: one composer per tile layer (`TileComposer` class). Rejected: one composer and one pair of scratch buffers are enough, since compositions are sequential and the buffers are reset on each draw.

### D2. Without effect, draw directly into the tile RT

When the composer has no effect pass, `draw` renders `geographicProjectionPass` directly with the tile RT as `writeBuffer`, without calling `EffectComposer.render()`. This is the current behavior and costs no extra pass.

### D3. With effects, off-screen ping-pong then copy into the tile RT

The `EffectComposer` is created lazily (it needs the renderer) with its own scratch render target, sized like the tile RT; `renderToScreen = false`. Its passes are: `geographicProjectionPass`, the effect passes, then three.js `SavePass`. `SavePass` copies `readBuffer` into its `renderTarget` (the tile RT) with `NoBlending`, has `needsSwap = false`, and ignores `renderToScreen`. It is never disposed, since `SavePass.dispose()` disposes its `renderTarget`.

Before each `render()`, `drawMap` sets `SavePass.renderTarget` to the tile RT (before any resize, since `SavePass.setSize` resizes its `renderTarget`), resets the buffers (`writeBuffer = renderTarget1`, `readBuffer = renderTarget2`, both scratch), and resizes the scratch buffers and passes if the tile RT size changed. The tile RT is therefore only written by the last pass, and no other tile RT is ever referenced by the composer.

- Alternative: use the tile RT as `renderTarget1`, as today. Rejected: the final buffer depends on the number of swaps, and the stale buffer can be another tile's RT.
- Alternative: a custom copy pass. Rejected: `SavePass` already copies the read buffer into a given render target.

### D4. Explicit output extent for the geographic projection pass

`GeographicProjectionPass` gets an `outputExtent` property, set by `draw` from `renderTarget.texture.extent`, instead of reading `writeBuffer.texture.extent`. It can then write into the scratch buffer.

### D5. Public API on `TiledGeometryLayer`

- `config.compositionPasses`: array of three.js `Pass`, default `[]`.
- `addCompositionPass(pass)` / `removeCompositionPass(pass)`: modify the layer's `compositionPasses` array in place (shared with the tile materials), then set `layersNeedUpdate` on the materials of every tile of the layer (traversal of `object3d`). The application calls `view.notifyChange()`.
- The application owns the passes: the layer does not dispose them.

### D6. Remove the hard-coded `dotPass`

The `DotScreenPass` instance and its import are removed from `WebGLComposer.ts`. A new example applies a `DotScreenPass` (or a simple `ShaderPass`) with the new API.

## Risks / Trade-offs

- [One extra copy pass into the tile RT per composition, plus the effect passes, when effects are set] -> only when effects are configured; compositions happen on data or style changes, not every frame.
- [Pass `setSize` uses the scratch size (256x256), not the screen size] -> effects such as `DotScreenPass` scale with the tile texture, not the screen; documented in the API.
- [Transparency: an effect pass may produce opaque pixels where no color layer has data] -> the effect is responsible for preserving alpha; documented.
- [Composer passes shared across tiles] -> passes must not keep per-tile state; same contract as three.js post-processing.

## Migration Plan

Additive API. The removed `dotPass` was never enabled in a release. Rollback means reverting the change.
