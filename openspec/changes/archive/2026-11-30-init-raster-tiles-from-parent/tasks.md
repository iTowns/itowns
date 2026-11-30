# Tasks

## 1. RasterTile inheritance

- [x] 1.1 Write failing tests in `packages/Main/test/unit/layeredmaterial.js`: `RasterTile.initFromParent` copies the best parent texture per child extent with `transformToParent` map transforms and the parent level, and marks `noMoreUpdatePossible` when the next level to fetch is not above the inherited level. Verify with `npm run test-unit` (tests fail).
- [x] 1.2 Restore `RasterTile.initFromParent(parentRaster)` in `packages/Main/src/Renderer/RasterTile.js` using `mapTransforms`. Verify that the tests from 1.1 pass.
- [x] 1.3 ~~Track inherited textures (`inherited`, `hasOwnData()`) to never dispose them~~ Dropped (design D4): no ownership tracking.
- [x] 1.4 Add a failing test in `packages/Main/test/unit/tilemesh.js`: `RasterElevationTile.initFromParent` computes min/max on the child crop (for example 100..150 within a 100..2000 parent) and dispatches `rasterElevationLevelChanged`. Then implement the override using the static `RasterElevationTile.updateMinMaxElevation`. Verify with `npm run test-unit`.

## 2. Layer creation of child rasters

- [x] 2.1 Add failing tests in `packages/Main/test/unit/tiledGeometryLayer.js`: `TiledGeometryLayer.convert(parent, extent)` links the tile to its parent, and `update()` of a color or elevation layer creates an initialized raster on the child. Verify with `npm run test-unit` (tests fail).
- [x] 2.2 In `TiledGeometryLayer.convert`, add the tile to `requester`, and remove `node.add(child)` from `subdivideNode`. Do not use `onNodeCreated`. Implement `addRasterTile(node)`, called from `RasterLayer.update`, calling `initFromParent(this.getRasterTile(node.parent))`, honoring `noTextureParentOutsideLimit`. Remove the commented-out block. Verify that the tests from 2.1 pass.
- [x] 2.3 Replace `getRasterTileParent(node)` with `getRasterTile(node)`: `RasterLayer` returns `material.getTile(this.id)` (the `ColorLayer` override is removed), `ElevationLayer` returns `material.getCurrentElevationTile()`. Move the `ElevationLayer` scale listener from `onNodeCreated` to `addRasterTile`. Verify with `npm run test-unit`.
- [x] 2.4 Add tests: a layer created at runtime initializes existing children from `node.parent` through `update()`; a child outside the source extent of a `noTextureParentOutsideLimit` layer inherits nothing. Verify with `npm run test-unit`.

## 3. Composition of inherited data

- [x] 3.1 Add a test in `packages/Main/test/unit/layeredmaterial.js`: a tile whose color rasters hold only inherited textures composes its own render target (keyed by its extent) and sets it as `map`.
- [x] 3.2 ~~Skip the composition when the `map` comes from an ancestor, `RasterTile.inherited`, `mapTransform` copy in the material or the composer~~ Dropped (design D5, D6): every tile composes its own render target; `LayeredMaterial`, `WebGLComposer` and `GeographicTransformMaterials` are not modified.
- [x] 3.3 ~~`geoTransformFS.glsl`: compute the full input and output coordinates and derive the texture uv from the texture extent (`mapToUvTransform`: Web Mercator coordinates to texture coordinates), so that a texture covering a larger extent is cropped. Remove the dependency on `mapTransform` for the non-optimized path. Verify the alignment of inherited and own imagery in `examples/view_3d_map.html` (WGS84 and Web Mercator layers).~~ Dropped: out of scope for this change.
- [x] 3.4 ~~Check the optimized path (`OPTIMIZED`, which still uses `mapTransform`) against an inherited texture, and decide whether it must follow the full coordinate computation.~~ Dropped: out of scope for this change.

## 5. Composition and loading of inherited data

- [x] 5.2 Add failing tests in `packages/Main/test/unit/layeredmaterial.js`: `RasterLayer.update` loads a rendered tile, not a hidden one, and not a tile being subdivided. Then skip loading while `node.pendingSubdivision`. Verify with `npm run test-unit`.
- [x] 5.3 Link root tiles to the layer `object3d` in `TiledGeometryLayer.convert` (`requester ?? this.object3d`) and remove the separate add from the constructor. Verify with `npm run test-unit`.

## 6. Integration checks

- [x] 6.1 Run `npm run lint` and `npm run typecheck` and verify that both pass.
- [x] 6.2 Run `npm test` (unit and functional) and verify that the globe, planar and elevation examples pass.
- [x] 6.3 Manually check `examples/view_3d_map.html` and a planar example while zooming fast. Verify that children display parent imagery and relief immediately, that there is no flicker or holes, and that tiles over flat areas get tight bounding boxes (debug OBB).
