# Spec Delta

## Purpose

Lets applications apply image effects to the composited color imagery of terrain tiles, after all visible color layers are drawn and before the tile is rendered.

## ADDED Requirements

### Requirement: Effects apply to the composited imagery of each tile
A terrain tile layer SHALL apply its composition effects, in their configured order, to the composited imagery of each of its tiles, after all visible color layers are drawn.

#### Scenario: One effect
- **WHEN** a globe or planar layer is configured with one composition effect and a tile displays two color layers
- **THEN** the tile displays the two layers composed together, then transformed by the effect

#### Scenario: Several effects
- **WHEN** a layer is configured with two composition effects
- **THEN** the second effect is applied to the output of the first one

#### Scenario: Inherited imagery
- **WHEN** a child tile displays imagery inherited from its parent
- **THEN** the effects are applied to that imagery as to any composited imagery

### Requirement: Effects never draw on the screen
Composition effects SHALL only write into the imagery of the tile being composed, never into the screen or the view's render target.

#### Scenario: Effect configured
- **WHEN** a tile is composed with effects
- **THEN** the view frame does not contain the effect output outside the tile surfaces

### Requirement: Effects are isolated between tiles and layers
Composing a tile SHALL NOT modify the imagery of any other tile, and the effects of a tile layer SHALL NOT apply to the tiles of another tile layer.

#### Scenario: Consecutive tiles
- **WHEN** two tiles are composed one after the other with an effect
- **THEN** the imagery of the first tile is unchanged by the composition of the second

#### Scenario: Two globes
- **WHEN** a view holds two tile layers and only one has composition effects
- **THEN** the tiles of the other layer display their imagery without effect

### Requirement: No effect leaves the imagery unchanged
A tile layer without composition effects SHALL display the same imagery as before this capability, with no extra rendering step.

#### Scenario: Default configuration
- **WHEN** a layer is created without composition effects
- **THEN** its tiles display their composed color layers unchanged

### Requirement: Effects can change at runtime
Adding or removing a composition effect SHALL re-compose the displayed tiles of the layer at the next view update, without reloading any data. As for other layer properties, the application requests that update with `view.notifyChange()`.

#### Scenario: Add an effect
- **WHEN** an application adds a composition effect to a displayed layer and notifies the view
- **THEN** the displayed tiles show the effect at the next frame, without reloading any data

#### Scenario: Remove an effect
- **WHEN** an application removes the last composition effect of a layer and notifies the view
- **THEN** the displayed tiles show their imagery without effect at the next frame

### Requirement: Elevation is not affected
Composition effects SHALL only apply to color imagery, not to elevation data.

#### Scenario: Elevation layer
- **WHEN** a layer with composition effects displays an elevation layer
- **THEN** the displacement of the tiles and their bounding boxes are unchanged
