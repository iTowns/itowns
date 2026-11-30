# Proposal

## Why

In `examples/vector_tile_raster_2d.html`, tiles that display imagery inherited from an ancestor show the ancestor's whole texture stretched over the tile, instead of the part that covers the tile. In a browser with vector-tile responses held after a zoom, each level-10 child's render target is pixel-identical to its level-9 parent's whole render target, so Paris is repeated in each quadrant. The same distortion stays on screen when a tile cannot load its own data: a tile whose `.pbf` returns 404 keeps displaying a stretched ancestor tile.

The cause is in the tile composition (render to texture). `WebGLComposer` picks a geographic transform material from the layer CRS and the tile CRS. When they are equal, as for EPSG:3857 layers on a planar EPSG:3857 view, it uses `materialUnit`, a plain copy shader that ignores the texture extent. The crop added by the archived `init-raster-tiles-from-parent` change (D6) covers only the Web Mercator to WGS84 materials. This breaks the existing `terrain-raster-inheritance` requirement that inherited imagery is aligned "in the same projection as the tile".

## What Changes

- When the layer CRS equals the tile CRS, the composition draws only the part of each texture that covers the tile. It computes the crop from the texture extent and the tile extent, as the Web Mercator to WGS84 materials already do.
- A texture whose extent equals the tile extent is still drawn unchanged, so imagery loaded at the tile's own level renders as before.
- The fix applies to every view and layer pair with the same CRS (planar views, and globe views with EPSG:4326 color layers), not only vector tiles.
- Out of scope (observed during the investigation):
  - `TiledGeometryLayer.subdivideNode` notifies with `notifyChange(node, false)` after creating children, so the frame is not redrawn until another event occurs. This hides the issue while data loads fast, but it is a separate redraw-scheduling question.
  - Color layers whose CRS differs from the tile CRS and is not EPSG:3857 on an EPSG:4326 tile still get no transform material.
  - Shared parent textures are still disposed by children. This is an accepted risk of the archived design.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terrain-raster-inheritance`: the "Child tile displays inherited imagery" requirement states that inherited textures are cropped when the layer and the tile share a CRS. It also covers textures inherited from an ancestor several levels up, which a tile keeps when it cannot load its own data.

## Impact

- `packages/Main/src/Renderer/GeographicTransformMaterials.js`: the same-CRS material crops the texture with a `mapTransform` computed from the texture extent and the output extent.
- `packages/Main/src/Renderer/Shader/geoTransformFS.glsl`: the crop path, which uses `mapTransform`, is no longer limited to the EPSG:4326/EPSG:3857 define.
- `packages/Main/src/Renderer/WebGLComposer.ts`: no change expected; it keeps selecting the material by CRS.
- Tests in `packages/Main/test/unit` (new focused cases on the same-CRS material crop).
- No public API change.
