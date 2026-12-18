# Tasks

## 1. Off-screen composition pipeline

- [x] 1.1 Write failing tests in `packages/Main/test/unit/webglcomposer.js` with a stub renderer recording `setRenderTarget` calls and a stub effect pass: with one effect, `drawMap` never calls `setRenderTarget(null)`, the last write targets the tile render target, and two consecutive draws on two tile render targets never write into the first one during the second. Verify with `npm run base-test-unit -- test/unit/webglcomposer.js` (tests fail).
- [x] 1.2 Add `outputExtent` to `GeographicProjectionPass` and use it instead of `writeBuffer.texture.extent`. Verify that existing composition tests still pass with `npm run base-test-unit -- test/unit/layeredmaterial.js`.
- [x] 1.3 Implement the final copy with three.js `SavePass` and the `compositionPasses` argument of `drawMap` in `packages/Main/src/Renderer/WebGLComposer.ts` (design D1-D3): direct draw without effects, single lazy shared `EffectComposer` with scratch buffers and `renderToScreen = false`, buffer reset per draw, resize on tile size change. Remove `dotPass` and its import. Verify that the tests from 1.1 pass.
- [x] 1.4 Add a test: with no effect, `drawMap` renders a single pass directly into the tile render target, also right after a draw with effects of another layer. Verify with `npm run base-test-unit -- test/unit/webglcomposer.js`.

## 2. Wire the composer to tile layers and materials

- [x] 2.1 Add failing tests in `packages/Main/test/unit/tiledGeometryLayer.js`: tiles created by `convert()` share the layer's `compositionPasses` array; the passes of two layers stay separate; `compositionPasses` from the config are applied. Verify with `npm run base-test-unit -- test/unit/tiledGeometryLayer.js` (tests fail).
- [x] 2.2 Store `config.compositionPasses` on `TiledGeometryLayer` and assign the array to each tile material in `convert()` next to `renderTargetCache`. In `LayeredMaterial`, pass `compositionPasses` to `drawMap`. Verify that the tests from 2.1 pass.
- [x] 2.3 Add tests then implement `addCompositionPass` / `removeCompositionPass`: they update the composer and set `layersNeedUpdate` on every tile material of the layer; the layer does not dispose the passes. Verify with `npm run base-test-unit -- test/unit/tiledGeometryLayer.js`.
- [x] 2.4 Document `compositionPasses`, `addCompositionPass` and `removeCompositionPass` in the `TiledGeometryLayer` JSDoc with a code example (pass size follows the tile texture, effects must preserve alpha, call `view.notifyChange()` after a change). Verify with `npm run lint`.

## 3. Example

- [x] 3.1 Add `examples/effects_tile_composition.html` applying a `DotScreenPass` to a globe with a toggle that adds and removes it, and register it in `examples/config.json`. Verify by opening it with `npm start`: the effect appears only on the terrain, never on the whole screen, and toggling it updates the tiles without reloading data.

## 4. Integration checks

- [x] 4.1 Run `npm run lint`, `npm run typecheck` and `npm run test-unit` and verify that they pass (no new failures compared to the baseline).
- [x] 4.2 Run the functional tests (`CHROME=<chrome path> npm run test-functional`) and verify no new failures on globe and planar examples.
- [x] 4.3 Manually check `examples/view_multiglobe.html` with an effect on one globe only: the other globe is unaffected, and zooming in and out shows no imagery written into wrong tiles.
