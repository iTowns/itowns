# Spec Delta

## MODIFIED Requirements

### Requirement: Child tile displays inherited imagery
A newly created terrain tile SHALL display the imagery of its parent tile, cropped to its own extent, until its own imagery is loaded.

#### Scenario: Child created under a tile with loaded imagery
- **WHEN** a tile is subdivided and its parent displays imagery from a color layer
- **THEN** each child displays the parent imagery restricted to the child's extent at its first render, without any new network request
- **AND** the child composes that imagery into its own render target from its own rasters, initialized with the parent textures

#### Scenario: Inherited imagery is aligned
- **WHEN** a child composes a parent texture, in the same projection as the tile or in Web Mercator on a geographic tile
- **THEN** the texture uv is derived from the extent of the texture and the extent of the child, and the part of the texture covering the child's extent is displayed, at the same place as the child's own imagery once loaded, never the whole parent texture stretched over the child

#### Scenario: Color layer in the projection of the tile
- **WHEN** a color layer and the tile share the same projection, as an EPSG:3857 vector tile layer on a planar EPSG:3857 view, and a child of level 10 composes the texture inherited from its level 9 parent
- **THEN** the child's composed imagery equals the quarter of the parent's composed imagery covering the child, upscaled, and not the parent's whole imagery

#### Scenario: Texture inherited from a distant ancestor
- **WHEN** a tile cannot load its own imagery for a color layer, for instance because the source answers with an error, and keeps a texture inherited from an ancestor several levels up
- **THEN** the tile displays only the part of that texture covering its extent, aligned with its neighbors

#### Scenario: Texture matching the tile extent
- **WHEN** a tile composes a texture whose extent equals the tile extent
- **THEN** the whole texture is displayed on the tile, unchanged

#### Scenario: Child receives its own imagery
- **WHEN** a child tile loads imagery for one of its color layers
- **THEN** the child displays its own imagery composed with the other color layers in their configured order
