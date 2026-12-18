# terrain-color-composition Specification

## Purpose

Defines how the visible color layers of a terrain tile are composed into the imagery the tile displays: which layers are drawn and in which order, how each one is projected to the tile's projection, and what the tile shows when there is nothing to draw.

## Requirements

### Requirement: Layers without imagery do not block the composition
A terrain tile SHALL display every visible color layer that has imagery on the tile, own or inherited, even when another visible color layer has no imagery on it, whether that layer is still loading or has no data on the tile's extent.

#### Scenario: Vector file layer limited to its data extent
- **WHEN** a globe displays a WMTS color layer and a color layer from a GeoJSON file covering one French department, and a tile lies outside that department
- **THEN** the tile displays the WMTS imagery, as it does when the GeoJSON layer is hidden

#### Scenario: Several vector file layers
- **WHEN** two color layers from GeoJSON files are visible and a tile lies outside both data extents
- **THEN** the tile displays the other visible color layers

#### Scenario: Layer still loading
- **WHEN** a visible color layer has no imagery yet on a tile while another visible color layer has imagery on it
- **THEN** the tile displays the layer that has imagery, then displays both once the loading layer receives its imagery

#### Scenario: Tile inside the vector data extent
- **WHEN** a tile lies inside the data extent of a visible GeoJSON color layer drawn above a WMTS color layer
- **THEN** the tile displays the vector features over the WMTS imagery

### Requirement: Layers are drawn in the configured order
A terrain tile SHALL draw its visible color layers that have imagery in the configured color layer order, the next layer over the previous one, with each layer's opacity.

#### Scenario: Order of a raster and a vector layer
- **WHEN** a WMTS color layer is first in the color layer order and a GeoJSON color layer is after it
- **THEN** the vector features are drawn over the WMTS imagery

#### Scenario: Order changed at runtime
- **WHEN** the color layer order is changed
- **THEN** the tiles display the layers in the new order

### Requirement: Each layer is projected from its own projection
A terrain tile SHALL project the imagery of each color layer from that layer's projection to the tile's projection, independently of the projection of the other color layers composed on the same tile.

#### Scenario: Web Mercator and geographic layers on a globe
- **WHEN** a globe tile in EPSG:4326 displays an EPSG:3857 WMTS color layer first and an EPSG:4326 GeoJSON color layer after it
- **THEN** the WMTS imagery is reprojected from Web Mercator and the vector features are drawn at their geographic position, on large and small tiles alike

#### Scenario: Geographic layer first
- **WHEN** the EPSG:4326 color layer is first in the order and the EPSG:3857 color layer is after it
- **THEN** both layers are drawn at the same positions as with the opposite order

#### Scenario: Layer in the tile projection
- **WHEN** a color layer has the same projection as the tile
- **THEN** its imagery is drawn as before, cropped to the tile extent

### Requirement: Unsupported projections only affect their layer
When a color layer's projection cannot be transformed to the tile's projection, the tile SHALL NOT display that layer and SHALL display its other visible color layers.

#### Scenario: Layer with an unsupported projection
- **WHEN** a tile displays a color layer in its own projection and a color layer whose projection has no transform to the tile projection
- **THEN** the tile displays the first layer and not the second

### Requirement: No imagery left to compose
When no visible color layer has imagery on a terrain tile, the tile SHALL display no imagery, and SHALL NOT keep displaying a composite made before.

#### Scenario: All color layers hidden
- **WHEN** every color layer displayed by a tile is hidden
- **THEN** the tile displays its base color, without the imagery of the hidden layers

#### Scenario: Only layers without data
- **WHEN** the only visible color layer is a GeoJSON layer and a tile lies outside its data extent
- **THEN** the tile displays its base color

#### Scenario: Areas not covered by any layer
- **WHEN** a tile displays only a transparent vector color layer and the view's background color is set by the sky
- **THEN** the tile displays its base color where no feature is drawn, not the background color of the view

#### Scenario: Semi-transparent imagery over the base color
- **WHEN** a tile displays only a vector color layer whose fill has opacity 0.5
- **THEN** the fill is blended once with the tile's base color, half fill color and half base color, and is not darkened

#### Scenario: Semi-transparent imagery over an opaque layer
- **WHEN** a vector color layer whose fill has opacity 0.5 is drawn over an opaque imagery layer
- **THEN** the fill is blended once with the imagery, half fill color and half imagery, and is not darkened

#### Scenario: Layer shown again
- **WHEN** a hidden color layer that has imagery on a tile is shown again
- **THEN** the tile displays that imagery again
