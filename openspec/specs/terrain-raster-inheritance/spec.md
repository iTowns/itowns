# terrain-raster-inheritance Specification

## Purpose

Defines how a newly created terrain tile inherits imagery and elevation from its parent tile, so it renders, culls and refines correctly before its own raster data is loaded.

## Requirements

### Requirement: Inheritance goes through the child's raster data
A newly created terrain tile SHALL inherit imagery and elevation only by initializing its own raster data from its parent's raster data when its raster layers first update it. It SHALL NOT reuse the imagery or displacement displayed by the parent tile.

#### Scenario: Tile creation
- **WHEN** a tile is subdivided and a child tile is created
- **THEN** the child holds no imagery and no elevation of its parent until its raster layers update it

#### Scenario: First update of the child
- **WHEN** a raster layer updates a child tile for the first time and the parent tile holds data for that layer
- **THEN** the child's raster data for that layer is initialized with the parent data, before the child is rendered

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

### Requirement: Child tile is displaced by inherited elevation
A newly created terrain tile SHALL be displaced by the elevation data of its parent tile, cropped to its own extent, until its own elevation data is loaded.

#### Scenario: Child created under a tile with loaded elevation
- **WHEN** a tile is subdivided and its parent is displaced by elevation data
- **THEN** each child is displaced by the same elevation values on its extent at its first render

#### Scenario: Elevation data of level 0
- **WHEN** the best elevation data of a tile, own or inherited, is of level 0
- **THEN** the tile is displaced by that elevation data

### Requirement: Child bounding box matches inherited elevation
A newly created terrain tile SHALL start with the vertical bounds of its parent. Once its elevation raster data is initialized from the parent, its vertical bounds SHALL be computed from the inherited elevation values that cover the child's extent, not from the whole parent extent.

#### Scenario: Child at creation
- **WHEN** a child tile is created
- **THEN** its vertical bounds equal the parent's vertical bounds, including scale and geoid height

#### Scenario: Child covers a flat part of a mountainous parent
- **WHEN** the elevation raster data of a child is initialized over a part of its parent where inherited elevations range from 100 to 150 while the parent ranges from 100 to 2000
- **THEN** the child's vertical bounds become 100 to 150, scaled by the elevation layer scale

#### Scenario: No inherited elevation
- **WHEN** a child is created and its parent has no elevation data
- **THEN** the child's vertical bounds equal the parent's vertical bounds

### Requirement: Loading progresses from inherited data
A child tile SHALL consider inherited raster data as already available when choosing the next level to load, and SHALL NOT request a level lower than or equal to the inherited level.

#### Scenario: Progressive strategy
- **WHEN** a child inherits data of level 5 from its parent for a layer using a progressive update strategy
- **THEN** the next request for that layer targets a level greater than 5

#### Scenario: Tile not displayed
- **WHEN** a tile is hidden (its material is not visible) or is being subdivided
- **THEN** no request is issued for its raster layers, and it keeps its inherited data

#### Scenario: Inherited level already reaches the layer limit
- **WHEN** the inherited level equals the maximum level available for the layer on the child's extent
- **THEN** no request is issued for that layer on the child

### Requirement: Inherited data allows refinement
A child tile holding inherited data for every visible raster layer SHALL be eligible for subdivision without waiting for its own data.

#### Scenario: Fast zoom
- **WHEN** the camera zooms quickly and a child holds only inherited data for all its visible layers
- **THEN** the child can be subdivided in the next update, subject to the other subdivision criteria

### Requirement: Inheritance honors source limits
For a layer configured to show no parent texture outside its source limit, a child tile whose extent has no data in the source SHALL NOT inherit that layer's data.

#### Scenario: Child outside the source extent
- **WHEN** a child is created outside the source extent of a layer configured with `noTextureParentOutsideLimit`
- **THEN** the child does not display or use that layer's inherited data

### Requirement: Inheritance applies to layers added later
A raster layer added after a tile was created SHALL initialize that tile from the tile's parent data for that layer when available.

#### Scenario: Layer added at runtime
- **WHEN** a color or elevation layer is added to a view whose tiles already exist and a parent tile already holds data for that layer
- **THEN** the children of that tile are initialized with the parent data for that layer

### Requirement: Displayed imagery does not depend on ancestor render targets
A terrain tile SHALL display imagery composed into its own render target from its own rasters, and SHALL NOT keep displaying an ancestor's render target after its first render.

#### Scenario: Zoom out after a fast zoom in
- **WHEN** the camera zooms in quickly, intermediate tiles are subdivided before loading their own data, and the camera then zooms out
- **THEN** the intermediate tiles displayed again show their (inherited) imagery, never a blank or released texture

#### Scenario: Child is removed
- **WHEN** a child tile is removed from the view
- **THEN** its parent keeps displaying its imagery and elevation

### Requirement: Color layer without data on the child extent
A child tile SHALL keep displaying inherited imagery when one of its visible color layers has no data on the child's extent, preserving the current behavior.

#### Scenario: Color layer with a partial extent
- **WHEN** a child is created where one visible color layer has no data and another has data to load
- **THEN** the child keeps displaying the imagery inherited by its rasters for both layers
