import Ajv2020Ns from "ajv/dist/2020.js";
import type { ErrorObject, ValidateFunction } from "ajv/dist/2020.js";
import addFormatsNs, { type FormatsPlugin } from "ajv-formats";
import type { ValidationResult } from "./types.js";

// Handle CJS/ESM interop across Node.js ESM and bundlers (Vite/esbuild).
type Ajv2020Constructor = typeof Ajv2020Ns.default;

const Ajv2020 =
  (Ajv2020Ns as unknown as { default?: Ajv2020Constructor }).default ??
  (Ajv2020Ns as unknown as Ajv2020Constructor);
const addFormats: FormatsPlugin =
  (addFormatsNs as unknown as { default?: FormatsPlugin }).default ??
  (addFormatsNs as unknown as FormatsPlugin);

const ajv = new Ajv2020({
  allErrors: true,
  strict: false
});
addFormats(ajv);

const normalizedCoordSchema = {
  type: "number",
  minimum: 0,
  maximum: 1
} as const;

const positionSchema = {
  type: "object",
  additionalProperties: false,
  required: ["x", "y"],
  properties: {
    x: normalizedCoordSchema,
    y: normalizedCoordSchema
  }
} as const;

export const manifestSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  additionalProperties: false,
  required: [
    "version",
    "title",
    "defaultLayerId",
    "homeEntityId",
    "zoomTransitions",
    "layers",
    "collections"
  ],
  properties: {
    version: { type: "integer", minimum: 1 },
    title: { type: "string", minLength: 1 },
    subtitle: { type: "string" },
    defaultLayerId: { type: "string", minLength: 1 },
    homeEntityId: { type: "string", minLength: 1 },
    zoomTransitions: {
      type: "object",
      additionalProperties: false,
      required: ["peelStartScale", "peelFullScale"],
      properties: {
        peelStartScale: { type: "number", exclusiveMinimum: 0 },
        peelFullScale: { type: "number", exclusiveMinimum: 0 },
        homeProximityRadius: { type: "number", exclusiveMinimum: 0, maximum: 1 }
      }
    },
    layers: {
      type: "array",
      minItems: 1,
      items: { type: "string", minLength: 1 }
    },
    collections: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "label", "layerScope", "file"],
        properties: {
          id: { type: "string", minLength: 1 },
          label: { type: "string", minLength: 1 },
          icon: { type: "string", minLength: 1 },
          layerScope: { type: "string", enum: ["street", "interior", "all"] },
          file: { type: "string", minLength: 1 },
          fieldSchema: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["key", "label", "type"],
              properties: {
                key: { type: "string", minLength: 1 },
                label: { type: "string", minLength: 1 },
                type: {
                  type: "string",
                  enum: [
                    "text",
                    "textarea",
                    "number",
                    "url",
                    "phone",
                    "email",
                    "date",
                    "boolean"
                  ]
                }
              }
            }
          }
        }
      }
    }
  }
} as const;

export const layerSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  additionalProperties: false,
  required: ["id", "label", "kind", "levelGroup", "dimensions"],
  properties: {
    id: { type: "string", minLength: 1 },
    label: { type: "string", minLength: 1 },
    shortLabel: { type: "string", minLength: 1 },
    kind: { type: "string", enum: ["base", "child"] },
    levelGroup: { type: "string", enum: ["exterior", "interior"] },
    dimensions: {
      type: "object",
      additionalProperties: false,
      required: ["width", "height"],
      properties: {
        width: { type: "number", exclusiveMinimum: 0 },
        height: { type: "number", exclusiveMinimum: 0 },
        scalePxPerMeter: { type: "number", exclusiveMinimum: 0 }
      }
    },
    defaultVariantId: { type: "string", minLength: 1 },
    variants: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "label", "asset"],
        properties: {
          id: { type: "string", minLength: 1 },
          label: { type: "string", minLength: 1 },
          asset: { type: "string", minLength: 1 }
        }
      }
    },
    asset: { type: "string", minLength: 1 },
    parentLayerId: { type: "string", minLength: 1 },
    parentEntityId: { type: "string", minLength: 1 },
    floorOrder: { type: "number" },
    defaultOnZoomIn: { type: "boolean" },
    anchor: {
      type: "object",
      additionalProperties: false,
      required: ["x", "y", "width", "height", "rotationDeg"],
      properties: {
        x: normalizedCoordSchema,
        y: normalizedCoordSchema,
        width: { type: "number", exclusiveMinimum: 0, maximum: 1 },
        height: { type: "number", exclusiveMinimum: 0, maximum: 1 },
        rotationDeg: { type: "number", minimum: -360, maximum: 360 }
      }
    }
  },
  allOf: [
    {
      if: { properties: { kind: { const: "child" } }, required: ["kind"] },
      then: { required: ["parentLayerId", "asset", "anchor"] }
    },
    {
      if: { properties: { kind: { const: "base" } }, required: ["kind"] },
      then: {
        anyOf: [{ required: ["variants"] }, { required: ["asset"] }]
      }
    }
  ]
} as const;

export const occupantSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  additionalProperties: false,
  required: ["id", "kind", "confidence"],
  properties: {
    id: { type: "string", minLength: 1 },
    kind: { type: "string", enum: ["adult", "child", "pet"] },
    name: { type: "string" },
    description: { type: "string" },
    confidence: { type: "string", enum: ["confirmed", "likely", "unsure"] },
    roleOrSpecies: { type: "string" },
    approxAge: { type: "string" },
    count: { type: "string" },
    contact: { type: "string" },
    notes: { type: "string" },
    former: { type: "boolean" }
  }
} as const;

export const entitySchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  additionalProperties: false,
  required: [
    "id",
    "collection",
    "title",
    "shortLabel",
    "layerId",
    "category",
    "tags",
    "fields",
    "updatedAt"
  ],
  properties: {
    id: { type: "string", minLength: 1 },
    collection: { type: "string", minLength: 1 },
    title: { type: "string", minLength: 1 },
    shortLabel: { type: "string", minLength: 1 },
    isHome: { type: "boolean" },
    layerId: { type: "string", minLength: 1 },
    position: positionSchema,
    polygon: {
      type: "array",
      minItems: 3,
      items: positionSchema
    },
    category: { type: "string", minLength: 1 },
    tags: {
      type: "array",
      items: { type: "string", minLength: 1 }
    },
    fields: {
      type: "object",
      additionalProperties: {
        type: ["string", "number", "boolean"]
      }
    },
    occupants: {
      type: "array",
      items: occupantSchema
    },
    haEntities: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["entityId", "label"],
        properties: {
          entityId: {
            type: "string",
            pattern: "^[a-z][a-z0-9_]*\\.[a-z0-9_]+$"
          },
          label: { type: "string", minLength: 1 },
          unitOverride: { type: "string", minLength: 1 }
        }
      }
    },
    noteFile: { type: "string", minLength: 1 },
    updatedAt: { type: "string", format: "date-time" }
  }
} as const;

export const entitiesFileSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  additionalProperties: false,
  required: ["collection", "entities"],
  properties: {
    collection: { type: "string", minLength: 1 },
    entities: {
      type: "array",
      items: entitySchema
    }
  }
} as const;

const compiledManifest = ajv.compile(manifestSchema);
const compiledLayer = ajv.compile(layerSchema);
const compiledOccupant = ajv.compile(occupantSchema);
const compiledEntity = ajv.compile(entitySchema);
const compiledEntitiesFile = ajv.compile(entitiesFileSchema);

function formatErrors(errors: ErrorObject[] | null | undefined): string[] {
  if (!errors || errors.length === 0) {
    return ["Unknown validation error"];
  }
  return errors.map((err) => {
    const path = err.instancePath || "/";
    const detail = err.message ?? "validation failed";
    if (err.keyword === "additionalProperties" && err.params?.additionalProperty) {
      return `${path} ${detail} (${String(err.params.additionalProperty)})`;
    }
    if (err.keyword === "enum" && Array.isArray(err.params?.allowedValues)) {
      return `${path} ${detail}: ${(err.params.allowedValues as string[]).join(", ")}`;
    }
    return `${path} ${detail}`;
  });
}

function runValidator(
  validator: ValidateFunction,
  data: unknown
): ValidationResult {
  const valid = validator(data);
  if (!valid) {
    return { valid: false, errors: formatErrors(validator.errors) };
  }
  return { valid: true, errors: [] };
}

export function validateManifest(data: unknown): ValidationResult {
  const result = runValidator(compiledManifest, data);
  if (!result.valid) return result;

  const manifest = data as {
    zoomTransitions: { peelStartScale: number; peelFullScale: number };
  };
  if (manifest.zoomTransitions.peelFullScale <= manifest.zoomTransitions.peelStartScale) {
    return {
      valid: false,
      errors: ["/zoomTransitions peelFullScale must be greater than peelStartScale"]
    };
  }
  return result;
}

export function validateLayer(data: unknown): ValidationResult {
  return runValidator(compiledLayer, data);
}

function validateOccupantSemantics(
  occupants: Array<{
    id: string;
    name?: string;
    description?: string;
    roleOrSpecies?: string;
  }>,
  pathPrefix: string
): string[] {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  occupants.forEach((occ, idx) => {
    const p = `${pathPrefix}/${idx}`;
    if (seenIds.has(occ.id)) {
      errors.push(`${p}/id duplicate occupant id "${occ.id}"`);
    } else {
      seenIds.add(occ.id);
    }
    const hasIdentity = Boolean(
      occ.name?.trim() || occ.description?.trim() || occ.roleOrSpecies?.trim()
    );
    if (!hasIdentity) {
      errors.push(
        `${p} occupant must include at least one of name, description, or roleOrSpecies`
      );
    }
  });
  return errors;
}

export function validateOccupant(data: unknown): ValidationResult {
  const result = runValidator(compiledOccupant, data);
  if (!result.valid) return result;
  const occ = data as {
    id: string;
    name?: string;
    description?: string;
    roleOrSpecies?: string;
  };
  const semanticErrors = validateOccupantSemantics([occ], "");
  if (semanticErrors.length > 0) {
    return { valid: false, errors: semanticErrors };
  }
  return result;
}

export function validateEntity(data: unknown): ValidationResult {
  const result = runValidator(compiledEntity, data);
  if (!result.valid) return result;

  const entity = data as {
    occupants?: Array<{
      id: string;
      name?: string;
      description?: string;
      roleOrSpecies?: string;
    }>;
  };
  if (Array.isArray(entity.occupants) && entity.occupants.length > 0) {
    const occErrors = validateOccupantSemantics(entity.occupants, "/occupants");
    if (occErrors.length > 0) {
      return { valid: false, errors: occErrors };
    }
  }
  return result;
}

export function validateEntitiesFile(data: unknown): ValidationResult {
  const result = runValidator(compiledEntitiesFile, data);
  if (!result.valid) return result;

  const file = data as {
    collection: string;
    entities: Array<{
      id: string;
      collection: string;
      occupants?: Array<{
        id: string;
        name?: string;
        description?: string;
        roleOrSpecies?: string;
      }>;
    }>;
  };
  const mismatchErrors: string[] = [];
  file.entities.forEach((entity, idx) => {
    if (entity.collection !== file.collection) {
      mismatchErrors.push(
        `/entities/${idx}/collection must match file collection "${file.collection}" (got "${entity.collection}")`
      );
    }
    if (Array.isArray(entity.occupants) && entity.occupants.length > 0) {
      mismatchErrors.push(
        ...validateOccupantSemantics(entity.occupants, `/entities/${idx}/occupants`)
      );
    }
  });
  if (mismatchErrors.length > 0) {
    return { valid: false, errors: mismatchErrors };
  }
  return result;
}
