export const HOME_ATLAS_VERSION = "0.2.0";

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
  validateEntitiesFile,
  validateEntity,
  validateLayer,
  validateManifest
} from "./schemas.js";

export {
  clampNormalized,
  computeRoofPeelState,
  normalizedToPixel,
  pixelToNormalized
} from "./spatial.js";
