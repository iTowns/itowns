# terrain-imagery-effects Specification

## Purpose

Applies image effects to the composited color imagery of terrain tiles, after all visible color layers are drawn and before the tile is rendered. The effects are passes hard-coded in `WebGLComposer`, disabled by default; enabling one applies it to the tiles of every tile layer.

## Requirements

### Requirement: Effects apply to the composited imagery of each tile
The tile composition SHALL apply the enabled composition effects, in their declared order, to the composited imagery of each tile, after all visible color layers are drawn.

#### Scenario: One effect
- **WHEN** one composition effect is enabled and a tile displays two color layers
- **THEN** the tile displays the two layers composed together, then transformed by the effect

#### Scenario: Several effects
- **WHEN** two composition effects are enabled
- **THEN** the second effect is applied to the output of the first one

#### Scenario: Inherited imagery
- **WHEN** a child tile displays imagery inherited from its parent
- **THEN** the effects are applied to that imagery as to any composited imagery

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
When no composition effect is enabled, tiles SHALL display the same imagery as before this capability, with no extra rendering step.

#### Scenario: Default configuration
- **WHEN** the composition effects keep their default, disabled state
- **THEN** the tiles display their composed color layers unchanged

### Requirement: Elevation is not affected
Composition effects SHALL only apply to color imagery, not to elevation data.

#### Scenario: Elevation layer
- **WHEN** a composition effect is enabled and a tile layer displays an elevation layer
- **THEN** the displacement of the tiles and their bounding boxes are unchanged
