# Proposal

## Why

Since the `LayeredMaterial` refactor (one color map, one displacement map), a new child tile inherits its parent's imagery and elevation only by copying material uniforms in `convertToTile`. The child's per-node raster data objects (`RasterTile`) start empty because `RasterTile.initFromParent` was removed. As a result, loading strategies restart from scratch, subdivision waits for a network round-trip, and the bounding box, picking and labels rely on a second source of truth (uniforms) that the raster objects do not know about.

## What Changes

- Restore parent-to-child inheritance at the per-node data object level: each child `RasterTile` (color and elevation) is created when the tile is created and initialized from the matching parent `RasterTile` (textures, level, update state).
- Compute the elevation min/max of the inherited data on the child's crop, so the child's bounding box is tight from the start and derived from its elevation raster.
- Every displayed tile composes its own color render target from its rasters (render to texture), including rasters holding textures inherited from the parent. No material skips the composition by reusing an ancestor's render target.
- The geographic transform crops a texture covering a larger extent than the output (inherited) with the `mapTransform` computed from the extent of the texture and the output extent. The full coordinate computation in the shader is out of scope.
- `convertToTile` no longer copies the parent's `map`, `displacementMap` and `elevationLayer` uniforms: it keeps geometry, placement, geoid height and a bounding box copied from the parent until the elevation raster narrows it.
- An elevation of level 0 displaces the tile (`>= 0` instead of `> 0` in `LayeredMaterial`). There is no composition shortcut in the material.
- Attach a new tile to its parent in `convert()`, so raster layers can initialize their per-node data from `node.parent`. The `onNodeCreated` hook is not used: layers may not be attached yet when tiles are created, so no raster logic runs at tile creation.
- Do not load rasters for tiles being subdivided: they keep their inherited data.
- Keep the current behavior for a color layer that has no data on the child's extent: the child keeps the inherited composite.

## Capabilities

### New Capabilities

- `terrain-raster-inheritance`: how a newly created terrain tile inherits imagery and elevation from its parent, including display, bounding box, loading progression, source limits and composition of inherited textures.

### Modified Capabilities

None. There are no existing specs.

## Impact

- `packages/Main/src/Layer/TiledGeometryLayer.js`: `convert()` adds the new tile to its parent (the layer `object3d` for root tiles); `subdivideNode()` and the constructor no longer add it.
- `packages/Main/src/Layer/RasterLayer.js`, `ColorLayer.js`, `ElevationLayer.js`: raster tiles created and initialized from `node.parent` in `update(node)` through `addRasterTile(node)` (`onNodeCreated` is not used; the elevation scale listener is registered in `ElevationLayer.addRasterTile`); no loading while a tile is subdivided; `getRasterTileParent(node)` becomes `getRasterTile(node)`, called with `node.parent`; the commented-out `initFromParent` call is removed.
- `packages/Main/src/Renderer/RasterTile.js`: `initFromParent` restored.
- `packages/Main/src/Converter/convertToTile.ts`: parent uniform copy and crop min/max removed.
- `packages/Main/src/Renderer/LayeredMaterial.ts`: displacement applied from elevation level 0.
- Tests in `packages/Main/test/unit` (`tilemesh.js`, `layeredmaterial.js`, `tiledGeometryLayer.js`).
