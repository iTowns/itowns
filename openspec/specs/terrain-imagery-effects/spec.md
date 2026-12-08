# terrain-imagery-effects Specification

## Purpose

Applies image effects to the composited color imagery of terrain tiles, after all visible color layers are drawn and before the tile is rendered. The effects are passes hard-coded in `WebGLComposer`, disabled by default; enabling one applies it to the tiles of every tile layer.

## Requirements

### Requirement: Effects apply to the composited imagery of each tile
The tile composition SHALL apply the layer's `customPass`, when set and enabled, to the composited imagery of each tile, after all visible color layers are drawn.

#### Scenario: One effect
- **WHEN** a custom pass is set and a tile displays two color layers
- **THEN** the tile displays the two layers composed together, then transformed by the pass

#### Scenario: Several effects
- **WHEN** a user needs several effects on the same layer
- **THEN** they combine them in the single custom pass, whose output is the tile imagery

#### Scenario: Inherited imagery
- **WHEN** a child tile displays imagery inherited from its parent
- **THEN** the pass is applied to that imagery as to any composited imagery

### Requirement: Effects never draw on the screen
Composition effects SHALL only write into the imagery of the tile being composed, never into the screen or the view's render target.

#### Scenario: Effect configured
- **WHEN** a tile is composed with effects
- **THEN** the view frame does not contain the effect output outside the tile surfaces

### Requirement: Effects are isolated between tiles
Composing a tile SHALL NOT modify the imagery of any other tile.

#### Scenario: Consecutive tiles
- **WHEN** two tiles are composed one after the other with an effect
- **THEN** the imagery of the first tile is unchanged by the composition of the second

### Requirement: No effect leaves the imagery unchanged
When no custom pass is set or it is disabled, tiles SHALL display the same imagery as without this capability, with no extra rendering step.

#### Scenario: Default configuration
- **WHEN** `customPass` keeps its default `null` value
- **THEN** the tiles display their composed color layers unchanged

### Requirement: Elevation is not affected
Composition effects SHALL only apply to color imagery, not to elevation data.

#### Scenario: Elevation layer
- **WHEN** a composition effect is enabled and a tile layer displays an elevation layer
- **THEN** the displacement of the tiles and their bounding boxes are unchanged

### Requirement: A tile layer accepts one custom pass
A tile layer SHALL expose a `customPass` property holding a single three.js `Pass`, `null` by default. It SHALL be the only way for a user to add an effect to the composited imagery of the tiles.

#### Scenario: Generic pass with a custom fragment shader
- **WHEN** a user sets on a tile layer a generic shader pass whose fragment shader is their own
- **THEN** the tiles of that layer display their composed color layers transformed by that fragment shader

#### Scenario: Layer without custom pass
- **WHEN** `customPass` is `null`
- **THEN** the tiles display their composed color layers unchanged, with no extra rendering step

### Requirement: A color layer accepts one custom pass
A `ColorLayer` SHALL expose a `customPass` property holding a single three.js `Pass`, `null` by default, applied to the imagery of that layer only.

#### Scenario: Pass on one layer
- **WHEN** a tile displays two color layers and only one has a `customPass`
- **THEN** only the imagery of that layer is transformed by the pass, the other layer is unchanged

#### Scenario: Layer without custom pass
- **WHEN** a color layer's `customPass` is `null`
- **THEN** its imagery is drawn directly, with no extra rendering step

### Requirement: A color layer pass applies before blending
The pass of a color layer SHALL be applied to the layer imagery before it is blended with the other layers, and SHALL keep the layer opacity and order. The tile layer `customPass` SHALL then apply to the blended result.

#### Scenario: Opacity and order kept
- **WHEN** a color layer with a `customPass` has an opacity below 1 and another layer above it
- **THEN** the transformed layer is blended with that opacity and stays below the other layer

#### Scenario: Both passes
- **WHEN** a color layer and the tile layer both have a `customPass`
- **THEN** the tile layer pass is applied to the blend that contains the transformed color layer

#### Scenario: Runtime change
- **WHEN** a color layer `customPass` is set or cleared, then the view is notified of a change
- **THEN** the tiles displaying that layer are re-composed accordingly

#### Scenario: Inherited imagery
- **WHEN** a tile displays imagery of that layer inherited from its parent
- **THEN** the pass is applied to it as to any imagery of that layer

### Requirement: Tile composition projects each raster with one projection pass
The composition of a tile SHALL project each raster with the geographic projection pass, which handles exactly one raster tile. A layer custom pass SHALL be applied at the end of the projection method of its layer, and the enabled tile pass SHALL be applied last.

#### Scenario: One projection per raster
- **WHEN** a tile displays three color layers
- **THEN** the projection pass runs three times, each time for a single raster, in layer order

#### Scenario: Layer pass placement
- **WHEN** one of those rasters has a `customPass`
- **THEN** its raster is projected into a scratch target, the pass renders it, and the pass output is blended into the destination with the raster opacity; other rasters are projected directly

### Requirement: Custom pass changes update the tiles
Setting `customPass` at runtime SHALL re-compose the tiles of the layer at the next view update.

#### Scenario: Pass set after display
- **WHEN** `customPass` is set while tiles are displayed, then the view is notified of a change
- **THEN** the displayed tiles show the effect

#### Scenario: Pass cleared
- **WHEN** `customPass` is set to `null`
- **THEN** the tiles return to their unchanged composed imagery

### Requirement: Custom pass is scoped to its layer
A custom pass SHALL only apply to the tiles of the layer that holds it.

#### Scenario: Two tile layers
- **WHEN** only one of two tile layers in the same view has a `customPass`
- **THEN** the tiles of the other layer are unchanged

### Requirement: No GLSL chunk custom effect
The color layer material SHALL NOT provide a custom color effect through GLSL chunks: `colorLayerEffects.customEffect`, `ShaderChunk.customBodyColorLayer` and `ShaderChunk.customHeaderColorLayer` SHALL NOT exist.

#### Scenario: Removed API
- **WHEN** a user looks for a custom color layer effect
- **THEN** the only supported mechanism is the tile layer's `customPass`
