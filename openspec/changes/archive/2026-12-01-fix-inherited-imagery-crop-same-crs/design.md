# Design

## Context

See proposal.md (Why) for the symptom and how it was reproduced.

The color imagery of a tile is composed into the tile's render target by `drawMap` (`WebGLComposer.ts`). Its `GeographicProjectionPass` draws every texture of every visible color raster with a material chosen by `getGeographicTransformMaterial(layer.crs, outputExtent)`:

| Layer CRS → tile CRS | Material | Crop of a larger texture |
| --- | --- | --- |
| same CRS | `materialUnit` (three.js `CopyShader`) | none: the whole texture fills the target |
| EPSG:3857 → EPSG:4326, large tile | `materialMercatorToWGS84` | `mapToUvTransform` from the texture extent |
| EPSG:3857 → EPSG:4326, small tile | `materialMercatorToWGS84Optimized` | `mapTransform = outputExtent.transformToParent(textureExtent)` |

`RasterTile.initFromParent` gives a child the parent textures as they are. Their `extent` is the parent's extent, and `RasterTile.mapTransforms` stores the crop. The composer never reads `mapTransforms`: each material derives the uv from `texture.extent` and the output extent. Only `materialUnit` ignores both, so same-CRS views stretch inherited textures.

Observed values: texture extents are `Tile`s. They come from the source tiles, or, for vector sources, from the destination tile (`textureConverter`). They expose `toExtent(crs, target)`. The output extent is the `TileMesh.extent`, an `Extent` that exposes `transformToParent(extent, target)`.

## Goals / Non-Goals

**Goals:**
- Same-CRS composition crops each texture to the output extent, using the texture extent and the output extent, like the optimized Mercator material does.
- Keep the composition unchanged when the texture extent equals the output extent: the transform is identity.
- No allocation per draw: reuse module-level scratch objects, as the existing materials do.

**Non-Goals:**
- Using `RasterTile.mapTransforms` in the composer, or changing `RasterTile`, `RasterLayer` or `LayeredMaterial`.
- Redrawing the frame after subdivision (`notifyChange(node, false)` in `subdivideNode`).
- Supporting other CRS pairs in `getGeographicTransformMaterial`.
- Stopping children from disposing shared parent textures.

## Decisions

### D1. `materialUnit` becomes a cropping material

`materialUnit` keeps its name and role (input CRS equals output CRS). It is built with the `geoTransformFS.glsl` shader and a crop-only define. The crop `setTexture(texture)` of `materialMercatorToWGS84Optimized` moves into the `GeographicTransformMaterial` base class, shared by `materialUnit` and `materialMercatorToWGS84Optimized`. It computes `uniforms.mapTransform` from `texture.extent` converted into an `Extent` of the output CRS, using module-level scratch objects: `outputExtent.transformToParent(textureExtent, mapTransform)`. `materialMercatorToWGS84`, whose shader projects with `mapToUvTransform`, overrides it and does not compute `mapTransform`.

- Alternative: pass `RasterTile.mapTransforms[i]` to the pass. Rejected: these transforms are relative to the raster tiles in the layer CRS, not to the output extent, so they only fit the same-CRS case. That would give the composer a second source of crop data next to the one the Mercator materials use.
- Alternative: draw the parent's render target, cropped, into the child. Rejected: the `terrain-raster-inheritance` spec forbids depending on an ancestor's render target, which the `RenderTargetCache` can dispose.

### D2. The crop path in `geoTransformFS.glsl` no longer depends on the Mercator define

The `optimized(mapTransform, vUv)` function and the `OPTIMIZED` branch of `main()` are moved out of `#ifdef EPSG_4326_EPSG_3857`. `materialUnit` uses `defines: { OPTIMIZED: 1 }` without `EPSG_4326_EPSG_3857`. `materialMercatorToWGS84Optimized` keeps both defines and its output is unchanged. The `discard` of fragments outside `[0, 1]` applies as for the other materials, so a texture smaller than the output (several textures per tile) only draws its own area.

- Alternative: a dedicated `cropFS.glsl`. Rejected: it would duplicate the crop and discard code that already exists in `geoTransformFS.glsl`.

### D3. Textures always carry an extent

The composition requires `texture.extent`, as `materialMercatorToWGS84Optimized` already does: every texture produced by the tiled loading path carries one, and the pass always sets the output extent before the texture. `materialUnit` therefore has no fallback for a texture without an extent.

## Risks / Trade-offs

- [Linear filtering at the crop border samples texels just outside the child's part of the parent texture] → These texels are the neighboring imagery, continuous with the neighbor tile. This matches how the Mercator materials and the pre-render-to-texture shader behaved.
- [Floating-point precision at uv 0/1 could discard border fragments of a texture matching the tile] → For equal extents the transform is the exact identity (`offsetToParent` gives origin 0 and scale 1), so `vUv` stays in `[0, 1]`. A unit test covers the identity case.
- [Same-CRS views, including globe views with EPSG:4326 color layers, now run the `geoTransformFS` shader instead of `CopyShader`] → Same cost (one matrix-vector product per fragment). Output is identical for textures that match the tile.

## Migration Plan

No public API change and no migration. Rollback: revert the changes to `GeographicTransformMaterials.js` and `geoTransformFS.glsl`.
