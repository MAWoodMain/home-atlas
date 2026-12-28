export interface ZoomTransitions {
  peelStartScale: number;
  peelFullScale: number;
  /**
   * Optional isotropic proximity radius around the home anchor center,
   * expressed as a fraction of `Math.min(canvasSize.width, canvasSize.height)` (0..1].
   */
  homeProximityRadius?: number;
}

export type LayerScope = "street" | "interior" | "all";

export type FieldSchemaType =
  | "text"
  | "textarea"
  | "number"
  | "url"
  | "phone"
  | "email"
  | "date"
  | "boolean";

export interface FieldSchemaItem {
  key: string;
  label: string;
  type: FieldSchemaType;
}

export interface CollectionDefinition {
  id: string;
  label: string;
  icon?: string;
  layerScope: LayerScope;
  file: string;
  fieldSchema?: FieldSchemaItem[];
}

export interface Manifest {
  version: number;
  title: string;
  subtitle?: string;
  defaultLayerId: string;
  homeEntityId: string;
  zoomTransitions: ZoomTransitions;
  layers: string[];
  collections: CollectionDefinition[];
}

export type LayerKind = "base" | "child";

export type LevelGroup = "exterior" | "interior";

export interface LayerDimensions {
  width: number;
  height: number;
  scalePxPerMeter?: number;
}

export interface LayerVariant {
  id: string;
  label: string;
  asset: string;
}

export interface LayerAnchor {
  /** Normalized X coordinate (0..1) of the anchor center inside the parent layer. */
  x: number;
  /** Normalized Y coordinate (0..1) of the anchor center inside the parent layer. */
  y: number;
  /** Normalized width (0..1) as a fraction of parent canvas width. */
  width: number;
  /** Normalized height (0..1) as a fraction of parent canvas height. */
  height: number;
  /** Clockwise rotation in degrees around the anchor center. */
  rotationDeg: number;
}

export interface LayerDefinition {
  id: string;
  label: string;
  shortLabel?: string;
  kind: LayerKind;
  levelGroup: LevelGroup;
  dimensions: LayerDimensions;
  defaultVariantId?: string;
  variants?: LayerVariant[];
  asset?: string;
  parentLayerId?: string;
  parentEntityId?: string;
  floorOrder?: number;
  defaultOnZoomIn?: boolean;
  anchor?: LayerAnchor;
}

export interface EntityPosition {
  x: number;
  y: number;
}

export interface HaEntityBinding {
  entityId: string;
  label: string;
  unitOverride?: string;
}

export type OccupantKind = "adult" | "child" | "pet";

export type OccupantConfidence = "confirmed" | "likely" | "unsure";

export interface Occupant {
  id: string;
  /** Category: adult, child, or pet. */
  kind: OccupantKind;
  /** Known or suspected name (optional when name is unknown). */
  name?: string;
  /** Short identifying cue when name is unknown or helpful (e.g. "Guy with blue van", "Black lab"). */
  description?: string;
  /** Confidence level for this entry (name, presence, or residence). */
  confidence: OccupantConfidence;
  /** Role/relationship for people or species/breed for pets. */
  roleOrSpecies?: string;
  /** Approximate age or life stage (e.g. "40s", "~7", "Toddler", "Puppy"). */
  approxAge?: string;
  /** Optional count or uncertain range for unnamed groups (e.g. "2", "2-3", "2?"). */
  count?: string;
  /** Optional phone, email, or other contact detail. */
  contact?: string;
  /** Free-form personal memory notes (e.g. "Might be Steve not Dave", "Works nights"). */
  notes?: string;
  /** True when this person or pet has moved out or is no longer at the property. */
  former?: boolean;
}

export type EntityFieldValue = string | number | boolean;

export interface Entity {
  id: string;
  collection: string;
  title: string;
  shortLabel: string;
  isHome?: boolean;
  layerId: string;
  position?: EntityPosition;
  polygon?: EntityPosition[];
  category: string;
  tags: string[];
  fields: Record<string, EntityFieldValue>;
  occupants?: Occupant[];
  haEntities?: HaEntityBinding[];
  noteFile?: string;
  updatedAt: string;
}

export interface EntitiesFile {
  collection: string;
  entities: Entity[];
}

export interface BootstrapCapabilities {
  writable: boolean;
  haConnected: boolean;
}

export interface BootstrapPayload {
  manifest: Manifest;
  layers: LayerDefinition[];
  entities: Record<string, Entity[]>;
  capabilities: BootstrapCapabilities;
  warnings: string[];
}

export interface HaStateSnapshot {
  entityId: string;
  state: string;
  attributes: Record<string, unknown>;
  lastChanged?: string;
  lastUpdated?: string;
  friendlyName?: string;
  unitOfMeasurement?: string;
}

export interface HaStatesResponse {
  connected: boolean;
  states: Record<string, HaStateSnapshot>;
}

export interface ViewportState {
  /** Current zoom scale (1 = base fit scale). */
  scale: number;
  /** Normalized (0..1) X coordinate on the base canvas at the viewport center. */
  centerX: number;
  /** Normalized (0..1) Y coordinate on the base canvas at the viewport center. */
  centerY: number;
}

export interface RoofPeelResult {
  /** 0 = fully roofed (exterior), 1 = fully peeled (interior). */
  peelProgress: number;
  /** Opacity for exterior roof layer (1 - peelProgress). */
  roofOpacity: number;
  /** Opacity for active interior floor layer (peelProgress). */
  interiorOpacity: number;
  /** True when peelProgress > 0 and viewport is focused on the home anchor. */
  isInteriorContext: boolean;
  /** True when viewport center is within the home anchor proximity region. */
  isHomeFocused: boolean;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}
