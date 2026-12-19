import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  validateManifest,
  validateLayer,
  validateEntitiesFile,
  validateEntity
} from "../schemas.js";

const DEMO_DATA_DIR = resolve(import.meta.dirname, "../../../../demo-data");

function loadJson(relPath: string): unknown {
  return JSON.parse(readFileSync(join(DEMO_DATA_DIR, relPath), "utf8"));
}

describe("@home-atlas/shared JSON schemas", () => {
  describe("demo-data validation", () => {
    it("validates demo-data/manifest.json", () => {
      const manifest = loadJson("manifest.json");
      const result = validateManifest(manifest);
      expect(result).toEqual({ valid: true, errors: [] });
    });

    it("validates every layer file in demo-data/layers/", () => {
      const files = readdirSync(join(DEMO_DATA_DIR, "layers")).filter((f) =>
        f.endsWith(".json")
      );
      expect(files.length).toBeGreaterThan(0);

      for (const file of files) {
        const layer = loadJson(join("layers", file));
        const result = validateLayer(layer);
        expect(result, `Expected ${file} to be valid`).toEqual({
          valid: true,
          errors: []
        });
      }
    });

    it("validates every entities file in demo-data/entities/", () => {
      const files = readdirSync(join(DEMO_DATA_DIR, "entities")).filter((f) =>
        f.endsWith(".json")
      );
      expect(files.length).toBeGreaterThan(0);

      for (const file of files) {
        const entitiesFile = loadJson(join("entities", file));
        const result = validateEntitiesFile(entitiesFile);
        expect(result, `Expected ${file} to be valid`).toEqual({
          valid: true,
          errors: []
        });
      }
    });
  });

  describe("manifest validation failures", () => {
    it("rejects manifest missing required keys", () => {
      const result = validateManifest({
        version: 1,
        title: "Incomplete"
      });
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.join("\n")).toMatch(/defaultLayerId|zoomTransitions|layers|collections/);
    });

    it("rejects manifest when peelFullScale <= peelStartScale or non-positive", () => {
      const manifest = loadJson("manifest.json") as Record<string, unknown>;
      const bad = {
        ...manifest,
        zoomTransitions: { peelStartScale: 0, peelFullScale: -1 }
      };
      const result = validateManifest(bad);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  describe("layer validation failures", () => {
    it("rejects child layer with anchor coordinates outside 0..1", () => {
      const upper = loadJson("layers/floor-upper.json") as Record<string, unknown>;
      const bad = {
        ...upper,
        anchor: {
          ...(upper.anchor as Record<string, unknown>),
          x: 1.2,
          y: -0.1
        }
      };
      const result = validateLayer(bad);
      expect(result.valid).toBe(false);
      expect(result.errors.join("\n")).toMatch(/anchor\/x|anchor\/y|<= 1|>= 0/);
    });

    it("rejects layer missing required dimensions", () => {
      const street = loadJson("layers/street.json") as Record<string, unknown>;
      const { dimensions: _omit, ...withoutDimensions } = street;
      const result = validateLayer(withoutDimensions);
      expect(result.valid).toBe(false);
      expect(result.errors.join("\n")).toContain("dimensions");
    });
  });

  describe("entity and entities file validation failures", () => {
    it("rejects entity with normalized position < 0 or > 1", () => {
      const houses = loadJson("entities/houses.json") as {
        collection: string;
        entities: Array<Record<string, unknown>>;
      };

      const badNegative = {
        ...houses,
        entities: [
          {
            ...houses.entities[0],
            position: { x: -0.01, y: 0.5 }
          }
        ]
      };
      const resNeg = validateEntitiesFile(badNegative);
      expect(resNeg.valid).toBe(false);
      expect(resNeg.errors.join("\n")).toMatch(/position\/x|>= 0/);

      const badOverflow = {
        ...houses,
        entities: [
          {
            ...houses.entities[0],
            position: { x: 0.5, y: 1.05 }
          }
        ]
      };
      const resOver = validateEntitiesFile(badOverflow);
      expect(resOver.valid).toBe(false);
      expect(resOver.errors.join("\n")).toMatch(/position\/y|<= 1/);
    });

    it("rejects entity with malformed haEntities", () => {
      const houses = loadJson("entities/houses.json") as {
        collection: string;
        entities: Array<Record<string, unknown>>;
      };
      const home = houses.entities.find((e) => e.id === "house-14")!;

      const badEntityId = {
        ...home,
        haEntities: [{ entityId: "not_a_valid_ha_id", label: "Broken" }]
      };
      const res1 = validateEntity(badEntityId);
      expect(res1.valid).toBe(false);
      expect(res1.errors.join("\n")).toMatch(/haEntities|entityId|pattern/);

      const missingLabel = {
        ...home,
        haEntities: [{ entityId: "sensor.valid_id" }]
      };
      const res2 = validateEntity(missingLabel);
      expect(res2.valid).toBe(false);
      expect(res2.errors.join("\n")).toMatch(/label/);

      const notAnArray = {
        ...home,
        haEntities: "sensor.demo_home_power"
      };
      const res3 = validateEntity(notAnArray);
      expect(res3.valid).toBe(false);
      expect(res3.errors.join("\n")).toMatch(/haEntities|array/);
    });

    it("rejects entity missing required keys", () => {
      const result = validateEntity({
        id: "broken-1",
        collection: "houses"
      });
      expect(result.valid).toBe(false);
      expect(result.errors.join("\n")).toMatch(/title|shortLabel|layerId|category|tags|fields|updatedAt/);
    });
  });
});
