# Design

## Context

See `proposal.md` for the motivation. Current state after commits `ae509cad` and `25703b35`:

```
TiledGeometryLayer.subdivideNode
  -> convert(parent, extent)
       -> convertToTile.convert   copies parent uniforms: map, mapTransform,
                                  displacementMap, displacementMapTransform,
                                  elevationLayer (parent's RasterElevationTile),
                                  bbox Z computed on the crop
  -> later, RasterLayer.update(node)
       -> addRasterTile(node)         new RasterTile, level = -1, no texture
                                      (initFromParent call commented out)
```

Constraints:
- `LayeredMaterial` composes every visible color `RasterTile` into one render target per extent (`RenderTargetCache`, key `extent.toString()`), and uses one displacement texture from the best elevation `RasterTile`.
- `RenderTargetCache.set` tags the texture with `userData.textureSetId`; `markAsRendered()` protects any render target a rendered material uses, including one inherited from a parent.
- `TiledGeometryLayer.convert()` used to run before `node.add(child)`: `child.parent` was not set after conversion.
- `onNodeCreated` is banned for raster logic: `convert()` can create tiles before the layers are attached to the view.
- `RasterTile.dispose()` and `disposeRedrawnTextures()` dispose every texture they hold (see the TODO in `dispose`).
- Following `AGENTS.md`: per-node data objects (`RasterTile`) own their data, state and resources; converters only produce renderables; behavior shared by color and elevation layers belongs in `RasterLayer` / `RasterTile`, with specifics in subclasses.

## Goals / Non-Goals

**Goals:**
- One source of truth: the displayed imagery, displacement and bounding box of a tile come from its own `RasterTile`s, initialized from the parent's. `convertToTile` copies nothing from the parent material.
- After its first render, no material keeps a reference to an ancestor's render target.
- No new parameter: the parent is always reached through `node.parent`.

**Non-Goals:**
- Changing the composition rule for a color layer without data (see the spec's last requirement).
- Restoring RGBA elevation (`useRgbaTextureElevation`), which still throws.
- Changing loading strategies or the scheduler.

## Decisions

### D1. Raster tiles are created in `RasterLayer.update(node)`, not in `convertToTile` nor `onNodeCreated`

`TiledGeometryLayer.convert(requester, extent)` adds the new tile to `requester`, so `tile.parent` is set once the tile is converted. Root tiles have no requester (`convert(undefined, root)`): `convert` adds them to the layer's `object3d`, so every tile is linked in one place. `subdivideNode()` no longer calls `node.add(child)` and the constructor no longer adds the root tiles. `RasterLayer.update(node)` creates the raster with `addRasterTile(node)` when missing, initialized from `node.parent`. `ElevationLayer.addRasterTile` registers the `scale-property-changed` listener (removed on node `dispose`).

- Alternative: instantiate the rasters in `convertToTile`. Rejected: a converter turns data into a renderable and must not depend on layer data objects.
- Alternative: create the rasters in an `onNodeCreated(node)` hook. Rejected: the hook runs inside `convert()`, when layers may not be attached yet, so it is banned.
- Alternative: pass the parent as an extra argument to `onNodeCreated` and `addRasterTile`. Rejected: redundant with `node.parent`.

### D2. `addRasterTile(node)` initializes from `getRasterTile(node.parent)`

`RasterLayer.addRasterTile(node)` creates the raster and calls `rasterTile.initFromParent(this.getRasterTile(node.parent))`, unless `noTextureParentOutsideLimit` is set and no child extent has data in the source. `RasterLayer.getRasterTile(node)` returns the node's raster of this layer (`material.getTile(this.id)`), which covers color layers. `ElevationLayer.getRasterTile(node)` returns the node's current elevation raster (`material.getCurrentElevationTile()`). The same path covers layers added after tile creation.

### D3. `RasterTile.initFromParent(parentRaster)` restored on top of `mapTransforms`

For each child extent, take the best valid parent texture that contains it (`sortBestParentTextures`), then `setTexture(index, texture, childExtent.transformToParent(texture.extent))`. If `nextLevelToFetch(this) <= this.level`, call `state.noMoreUpdatePossible()`.

`RasterElevationTile.initFromParent` also computes min/max on the crop with the static `RasterElevationTile.updateMinMaxElevation(layer, texture, mapTransform)` (already introduced in `25703b35`). If the level changed, it dispatches `rasterElevationLevelChanged`. `ElevationLayer.addRasterTile` then calls `node.setBBoxZ()`, which reads the bounds from the elevation raster: one source of truth for the bounding box.

### D4. No ownership tracking of inherited textures

A child raster shares the parent textures without tracking them, as before the `LayeredMaterial` refactor. Disposing a shared `THREE.Texture` only releases its GPU copy: the image data stays in memory and three.js re-uploads it on next use.

- Alternative: per-index `inherited` flags and `hasOwnData()`. Rejected: extra state for a rare re-upload.

### D5. Each tile composes its own render target from its rasters

`LayeredMaterial.updateLayersUniforms` always draws the visible color rasters of the tile into the render target keyed by the tile extent, including rasters holding textures inherited from the parent. A tile never keeps a reference to an ancestor's render target, which the `RenderTargetCache` can evict and dispose while the tile is still displayed (blank tiles when zooming out).

The displacement map is taken from the current elevation raster when its level is `>= 0`, so an elevation of level 0, own or inherited, displaces the tile.

- Alternative: skip the composition while the rasters only hold inherited data and keep the parent's `map` uniform. Rejected: it depends on the lifetime of an ancestor's render target, and previous attempts looped between several fixes of the blank tiles.

### D6. The geographic transform crops inherited textures with `mapTransform`

An inherited texture covers the parent extent, larger than the child render target. `GeographicTransformMaterials` computes `mapTransform` from the extent of the texture and the output extent, so the composer displays only the part of the texture covering the child. `WebGLComposer` and `geoTransformFS.glsl` are unchanged.

- Alternative: compute the full input and output coordinates in `geoTransformFS.glsl` and derive the uv with `mapToUvTransform` (tasks 3.3, 3.4). Dropped: out of scope for this change; the current crop relies on longitude being linear in both projections.

### D7. `convertToTile` reduced to geometry, bounding box from the elevation raster

`convertToTile` no longer copies the parent's `map`, `displacementMap` and `elevationLayer` uniforms, nor computes min/max on the child's crop. It keeps geometry, placement, geoid height and a conservative bounding box from the parent's OBB Z. During the child's first update, `RasterElevationTile.initFromParent` computes min/max on the child's crop and `ElevationLayer.addRasterTile` calls `node.setBBoxZ()`, which reads the bounds from the elevation raster.

- Alternative: keep the uniform copy in `convertToTile` to bridge the time before the first update. Rejected: two sources of truth, and the rasters are initialized during the first update, before the first render.

### D9. Tiles being subdivided do not load

`RasterLayer.update()` does not load a raster while `node.pendingSubdivision`. The node is about to be replaced by its children and keeps its inherited data. Hidden tiles (`material.visible === false`) already did not load. `refinementCommandCancellationFn` alone was not enough: when several nodes subdivide in one update, the scheduler's single dequeue microtask can run before the later nodes' children are created.

## Risks / Trade-offs

- [A child has no raster until its first `update()`] -> the rasters are created and initialized during that update, before the first render; until then, the bounding box comes from the parent's OBB Z.
- [One `drawMap` per child at its first render, redrawing already composed imagery] -> accepted: same cost as any refresh of a displayed tile, and robust to the eviction of ancestor render targets.
- [A child disposes a shared parent texture when it replaces or releases it] -> three.js re-uploads the texture from its image data when the parent uses it again.
- [Color layer without textures on the child, e.g. `noTextureParentOutsideLimit` outside the limit] -> the composer skips the tile, as for any tile.
- [`convert()` now adds the tile to its requester, or to `object3d` for root tiles] -> internal contract; its callers are the constructor and `subdivideNode()`.
- [Crop of inherited textures relies on longitude being linear in both projections] -> to be checked visually on small tiles at high zoom (alignment of inherited and own imagery between WGS84 and Web Mercator layers).

## Migration Plan

Internal refactor. No public API removal. Rollback means reverting the change.
