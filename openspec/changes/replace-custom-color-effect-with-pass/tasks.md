## 1. Tests first

- [x] 1.1 Add a unit test (existing `packages/Main/test/unit` pattern) for `drawMap`/composition: with `customPass` set the pass is rendered once per tile and output lands in the tile render target; with `null` no composer is used
- [x] 1.2 Add a unit test for the `TiledGeometryLayer.customPass` setter: tile materials are flagged `layersNeedUpdate`, and the pass is scoped to its layer

## 2. Composition

- [x] 2.1 `WebGLComposer.ts`: remove `dotScreenPass` / `compositionPasses` imports and exports; make `drawMap` take the layer's optional pass; rebuild the composer passes when it changes
- [x] 2.2 `LayeredMaterial.ts`: remove `customEffect` from `colorLayerEffects`; add a reference to the layer's custom pass and forward it to `drawMap`
- [x] 2.3 `TiledGeometryLayer.js`: add `customPass` property (default `null`) with setter marking tiles for re-composition; give it to tile materials in `convert`; JSDoc with a `ShaderPass`/`CopyShader` example

## 3. Remove the GLSL chunk effect

- [x] 3.1 `ShaderChunk.js`: remove `customHeaderColorLayer`, `customBodyColorLayer` and the `custom_*_colorLayer` chunks
- [x] 3.2 `ColorLayer.js`: remove effect type `3` from docs; check `Undeprecator.js` and `Main.js` exports still compile

## 4. Examples and docs

- [x] 4.1 Rewrite `examples/customColorLayerEffect.html` (Sobel edge) with a `ShaderPass` set as `view.tileLayer.customPass`; adapt `examples/config.json` title if needed
- [ ] 4.2 Add the dot screen as a `customPass` usage in `examples/effects_postprocessing.html` if relevant
- [ ] 4.3 Note the breaking removal in the changelog/migration docs

## 5. ColorLayer.customPass

- [x] 5.1 Add unit tests first: a pass set on one color layer is rendered only for that layer's tiles, the other layer is untouched, opacity/order kept, and the setter flags the tile materials displaying the layer
- [x] 5.2 `ColorLayer.js` / `RasterTile.js`: add `customPass` (default `null`) and its transport to the composition; setter re-composes tiles; JSDoc with a `ShaderPass` example; verify the tests of 5.1 pass
- [x] 5.3 `WebGLComposer.ts`: first version with the layer pass handled inside `GeographicProjectionPass` (superseded by section 7)
- [ ] 5.4 Switch `examples/customColorLayerEffect.html` to `colorLayer.customPass` and check it in a browser

## 6. Validation

- [ ] 6.1 Run `npm run lint`, `npm run typecheck`, `npm run test-unit` and check the example in a browser

## 7. Decompose the composition into single-responsibility passes

- [ ] 7.1 Add unit tests first: `GeographicProjectionPass` draws exactly one raster (all its textures, its extent transform); `drawMap` projects each raster once in layer order, applies the layer `customPass` only to its raster, then applies the tile pass last
- [x] 7.2 `GeographicProjectionPass`: take a single raster instead of `tiles`; remove `renderWithLayerPass`, `_layerTargets` and the layer pass branch
- [x] 7.3 Remove `LayerBlendPass`, the `EffectComposer`/`SavePass` and the `getLayerTargets`, `projectRaster`, `composeWithLayerPass` helpers
- [x] 7.4 Add `projectLayer(renderer, raster, destination, customPass?)`: projects a raster into the destination, applying the layer pass at the end; `drawMap` clears the destination, calls `projectLayer` per raster, then applies the tile pass into the tile render target
- [ ] 7.5 Run the tests of 5.1 and `npm run test-unit`; re-check the example in a browser (5.4)
