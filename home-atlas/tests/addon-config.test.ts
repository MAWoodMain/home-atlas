import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ADDON_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(ADDON_DIR, "..");
const DEMO_DIR = path.join(ADDON_DIR, "demo-data");

describe("Home Assistant Supervisor add-on configuration", () => {
  it("has valid root repository.yaml metadata", () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, "repository.yaml"), "utf8");
    const parsed = YAML.parse(raw) as Record<string, unknown>;

    expect(parsed.name).toBeTypeOf("string");
    expect(parsed.url).toBe("https://github.com/MAWoodMain/home-atlas");
    expect(parsed.maintainer).toBe("MAWoodMain");
  });

  it("has valid home-atlas/config.yaml with required HA Supervisor keys", () => {
    const raw = fs.readFileSync(path.join(ADDON_DIR, "config.yaml"), "utf8");
    const cfg = YAML.parse(raw) as Record<string, unknown>;

    expect(cfg.slug).toBe("home_atlas");
    expect(cfg.version).toBe("0.3.0");
    expect(cfg.image).toBe("ghcr.io/mawoodmain/home-atlas-{arch}");
    expect(cfg.arch).toEqual(["aarch64", "armv7", "amd64"]);
    expect(cfg.init).toBe(true);
    expect(cfg.ingress).toBe(true);
    expect(cfg.ingress_port).toBe(8099);
    expect(cfg.homeassistant_api).toBe(true);
    expect(cfg.map).toContain("homeassistant_config:rw");
    expect(cfg.options).toEqual({
      data_dir: "/homeassistant/home-atlas",
      seed_demo_if_empty: true
    });
    expect(cfg.schema).toEqual({
      data_dir: "str",
      seed_demo_if_empty: "bool"
    });
  });

  it("includes executable run.sh and multi-stage Dockerfile", () => {
    const runShPath = path.join(ADDON_DIR, "run.sh");
    const stat = fs.statSync(runShPath);
    expect(stat.mode & 0o111).not.toBe(0);

    const dockerfile = fs.readFileSync(path.join(ADDON_DIR, "Dockerfile"), "utf8");
    expect(dockerfile).toContain("node:22-alpine");
    expect(dockerfile).toContain("EXPOSE 8099");
  });
});

describe("Fictional demo-data pack", () => {
  it("parses manifest, layers, and entities cleanly with valid file references", () => {
    const manifestPath = path.join(DEMO_DIR, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      homeEntityId: string;
      layers: string[];
      collections: Array<{ id: string; file: string }>;
    };

    expect(manifest.homeEntityId).toBe("house-14");
    expect(manifest.layers.length).toBeGreaterThanOrEqual(3);
    expect(manifest.collections.map((c) => c.id)).toEqual([
      "houses",
      "rooms",
      "utilities",
      "schedules",
      "local"
    ]);

    for (const layerRel of manifest.layers) {
      const layerPath = path.join(DEMO_DIR, layerRel);
      expect(fs.existsSync(layerPath)).toBe(true);
      const layer = JSON.parse(fs.readFileSync(layerPath, "utf8")) as {
        asset?: string;
        variants?: Array<{ asset: string }>;
      };

      if (layer.asset) {
        expect(fs.existsSync(path.join(DEMO_DIR, layer.asset))).toBe(true);
      }
      if (layer.variants) {
        for (const v of layer.variants) {
          expect(fs.existsSync(path.join(DEMO_DIR, v.asset))).toBe(true);
        }
      }
    }

    for (const col of manifest.collections) {
      const colPath = path.join(DEMO_DIR, col.file);
      expect(fs.existsSync(colPath)).toBe(true);
      const parsed = JSON.parse(fs.readFileSync(colPath, "utf8")) as {
        collection: string;
        entities: Array<{ id: string; noteFile?: string }>;
      };
      expect(parsed.collection).toBe(col.id);
      expect(parsed.entities.length).toBeGreaterThan(0);

      for (const entity of parsed.entities) {
        if (entity.noteFile) {
          expect(fs.existsSync(path.join(DEMO_DIR, entity.noteFile))).toBe(true);
        }
      }
    }
  });

  it("anchors floor-upper onto House 14's exact footprint and contains only fictional postcodes", () => {
    const houses = JSON.parse(
      fs.readFileSync(path.join(DEMO_DIR, "entities/houses.json"), "utf8")
    ) as {
      entities: Array<{ id: string; isHome?: boolean; position?: { x: number; y: number } }>;
    };
    const house14 = houses.entities.find((h) => h.id === "house-14");
    expect(house14?.isHome).toBe(true);

    const floorUpper = JSON.parse(
      fs.readFileSync(path.join(DEMO_DIR, "layers/floor-upper.json"), "utf8")
    ) as {
      defaultOnZoomIn: boolean;
      parentEntityId: string;
      anchor: { x: number; y: number; width: number; height: number; rotationDeg: number };
    };

    expect(floorUpper.defaultOnZoomIn).toBe(true);
    expect(floorUpper.parentEntityId).toBe("house-14");
    expect(floorUpper.anchor.x).toBe(house14?.position?.x);
    expect(floorUpper.anchor.y).toBe(house14?.position?.y);

    const allDemoFiles = [
      "manifest.json",
      "AGENTS.md",
      "notes/house-14.md",
      "notes/bins.md",
      "entities/houses.json",
      "entities/local.json"
    ];
    const ukPostcodePattern = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/g;
    for (const rel of allDemoFiles) {
      const content = fs.readFileSync(path.join(DEMO_DIR, rel), "utf8");
      const matches = content.match(ukPostcodePattern) ?? [];
      for (const m of matches) {
        expect(m).toBe("XX00 0XX");
      }
    }
  });
});
