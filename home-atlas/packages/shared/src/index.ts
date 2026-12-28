export const HOME_ATLAS_VERSION = "0.4.0";

export type {
  BootstrapCapabilities,
  BootstrapPayload,
  CollectionDefinition,
  EntitiesFile,
  Entity,
  EntityFieldValue,
  EntityPosition,
  FieldSchemaItem,
  FieldSchemaType,
  HaEntityBinding,
  HaStateSnapshot,
  HaStatesResponse,
  LayerAnchor,
  LayerDefinition,
  LayerDimensions,
  LayerKind,
  LayerScope,
  LayerVariant,
  LevelGroup,
  Manifest,
  Occupant,
  OccupantConfidence,
  OccupantKind,
  RoofPeelResult,
  ValidationResult,
  ViewportState,
  ZoomTransitions
} from "./types.js";

export {
  entitiesFileSchema,
  entitySchema,
  layerSchema,
  manifestSchema,
  occupantSchema,
  validateEntitiesFile,
  validateEntity,
  validateLayer,
  validateManifest,
  validateOccupant
} from "./schemas.js";

export {
  OCCUPANT_CONFIDENCE_LABELS,
  OCCUPANT_KIND_LABELS,
  formatOccupantPrimaryLabel,
  getOccupantSearchText,
  summarizeOccupants,
  type OccupantKindCount,
  type OccupantSummary
} from "./occupants.js";

export {
  clampNormalized,
  computeRoofPeelState,
  normalizedToPixel,
  pixelToNormalized
} from "./spatial.js";
