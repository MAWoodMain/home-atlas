import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Entity, LayerAnchor } from "@home-atlas/shared";
import {
  DataPackStore,
  NotFoundError,
  SafePathError,
  ValidationError
} from "../store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_DATA_DIR = path.resolve(__dirname, "../../../../demo-data");

describe("DataPackStore", () => {
  let tempRoot: string;
  let dataDir: string;
  let store: DataPackStore;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "home-atlas-store-"));
    dataDir = path.join(tempRoot, "data");
    await fs.cp(DEMO_DATA_DIR, dataDir, { recursive: true });
    store = new DataPackStore(dataDir);
  });

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it("bootstraps manifest, layers, and all entity collections", async () => {
    const payload = await store.bootstrap({ haConnected: true });

    expect(payload.manifest.title).toContain("14 Oakwood Close");
    expect(payload.layers).toHaveLength(3);
    expect(payload.layers.map((l) => l.id)).toEqual(
      expect.arrayContaining(["street", "floor-upper", "floor-ground"])
    );
    expect(Object.keys(payload.entities)).toEqual(
      expect.arrayContaining(["houses", "rooms", "utilities", "schedules", "local"])
    );
    expect(payload.entities.houses.length).toBeGreaterThanOrEqual(8);
    expect(payload.capabilities).toEqual({
      writable: true,
      haConnected: true
    });
    expect(payload.warnings).toEqual([]);
  });

  it("atomically upserts and deletes entities with canonical 2-space JSON and updatedAt", async () => {
    const housesPath = path.join(dataDir, "entities/houses.json");
    const newEntity: Entity = {
      id: "house-18",
      collection: "houses",
      title: "18 Oakwood Close",
      shortLabel: "No. 18",
      layerId: "street",
      position: { x: 0.12, y: 0.74 },
      category: "neighbour",
      tags: ["neighbour"],
      fields: {
        houseNumber: "18",
        residents: "Pat & Sam Lee"
      },
      updatedAt: "2020-01-01T00:00:00Z"
    };

    const created = await store.upsertEntity("houses", newEntity);
    expect(created.id).toBe("house-18");
    expect(created.updatedAt).not.toBe("2020-01-01T00:00:00Z");

    const rawAfterCreate = await fs.readFile(housesPath, "utf8");
    const parsedAfterCreate = JSON.parse(rawAfterCreate);
    expect(rawAfterCreate).toBe(`${JSON.stringify(parsedAfterCreate, null, 2)}\n`);
    expect(parsedAfterCreate.entities.some((e: Entity) => e.id === "house-18")).toBe(true);

    // Update existing entity
    const updated = await store.upsertEntity("houses", {
      ...created,
      shortLabel: "No. 18A"
    });
    expect(updated.shortLabel).toBe("No. 18A");

    // Delete entity
    await store.deleteEntity("houses", "house-18");
    const rawAfterDelete = await fs.readFile(housesPath, "utf8");
    const parsedAfterDelete = JSON.parse(rawAfterDelete);
    expect(rawAfterDelete).toBe(`${JSON.stringify(parsedAfterDelete, null, 2)}\n`);
    expect(parsedAfterDelete.entities.some((e: Entity) => e.id === "house-18")).toBe(false);

    // No stray .tmp files left behind
    const entitiesDirFiles = await fs.readdir(path.join(dataDir, "entities"));
    expect(entitiesDirFiles.some((f) => f.endsWith(".tmp"))).toBe(false);
  });

  it("leaves existing JSON file byte-for-byte unchanged when upsertEntity fails validation", async () => {
    const housesPath = path.join(dataDir, "entities/houses.json");
    const beforeBytes = await fs.readFile(housesPath);

    const invalidEntity = {
      id: "house-bad",
      collection: "houses",
      title: "Bad House",
      shortLabel: "Bad",
      layerId: "street",
      position: { x: 1.5, y: 0.5 }, // Invalid normalized coordinate > 1
      category: "neighbour",
      tags: [],
      fields: {},
      updatedAt: "2026-12-19T12:00:00Z"
    } as unknown as Entity;

    await expect(store.upsertEntity("houses", invalidEntity)).rejects.toBeInstanceOf(
      ValidationError
    );

    const afterBytes = await fs.readFile(housesPath);
    expect(afterBytes.equals(beforeBytes)).toBe(true);
  });

  it("rejects path traversal on resolveAssetPath and readNote/writeNote with SafePathError", async () => {
    expect(() => store.resolveAssetPath("../manifest.json")).toThrowError(SafePathError);
    expect(() => store.resolveAssetPath("../../etc/passwd")).toThrowError(SafePathError);
    expect(() => store.resolveAssetPath("/etc/passwd")).toThrowError(SafePathError);
    expect(() => store.resolveAssetPath("street\0.svg")).toThrowError(SafePathError);

    try {
      store.resolveAssetPath("../manifest.json");
    } catch (err) {
      expect(err).toBeInstanceOf(SafePathError);
      expect((err as SafePathError).code).toBe("SAFE_PATH_ERROR");
    }

    const validAsset = store.resolveAssetPath("street-satellite.svg");
    expect(validAsset).toBe(path.join(dataDir, "assets", "street-satellite.svg"));

    await expect(store.readNote("../manifest.json")).rejects.toBeInstanceOf(SafePathError);
    await expect(store.readNote(".secret.md")).rejects.toBeInstanceOf(SafePathError);
    await expect(store.readNote("sub/house-14.md")).rejects.toBeInstanceOf(SafePathError);
    await expect(store.readNote("notes.txt")).rejects.toBeInstanceOf(SafePathError);
    await expect(store.writeNote("../evil.md", "boom")).rejects.toBeInstanceOf(SafePathError);
    await expect(store.writeNote(".hidden.md", "boom")).rejects.toBeInstanceOf(SafePathError);
    await expect(store.readNote("missing-note.md")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("rejects symlinks inside notes/ pointing outside notes/ with SafePathError", async () => {
    const outsideNote = path.join(tempRoot, "outside-secret.md");
    await fs.writeFile(outsideNote, "# Outside Secret\n", "utf8");
    const noteLink = path.join(dataDir, "notes", "escape.md");
    await fs.symlink(outsideNote, noteLink);

    await expect(store.resolveNotePathVerified("escape.md")).rejects.toThrowError(SafePathError);
    await expect(store.readNote("escape.md")).rejects.toMatchObject({
      code: "SAFE_PATH_ERROR",
      statusCode: 403
    });
    await expect(store.writeNote("escape.md", "overwrite")).rejects.toMatchObject({
      code: "SAFE_PATH_ERROR",
      statusCode: 403
    });
    expect(await fs.readFile(outsideNote, "utf8")).toBe("# Outside Secret\n");

    const notesDirLinkRoot = path.join(tempRoot, "symlink-notes-data");
    await fs.cp(DEMO_DATA_DIR, notesDirLinkRoot, { recursive: true });
    await fs.rm(path.join(notesDirLinkRoot, "notes"), { recursive: true, force: true });
    const outsideNotesDir = path.join(tempRoot, "outside-notes-dir");
    await fs.mkdir(outsideNotesDir, { recursive: true });
    await fs.writeFile(path.join(outsideNotesDir, "leak.md"), "# Leak\n", "utf8");
    await fs.symlink(outsideNotesDir, path.join(notesDirLinkRoot, "notes"));

    const symlinkStore = new DataPackStore(notesDirLinkRoot);
    await expect(symlinkStore.readNote("leak.md")).rejects.toMatchObject({
      code: "SAFE_PATH_ERROR",
      statusCode: 403
    });
  });

  it("reads and writes valid Markdown notes atomically", async () => {
    const existing = await store.readNote("house-14.md");
    expect(existing).toContain("14 Oakwood Close");

    await store.writeNote("garden-shed.md", "# Garden Shed\n\nPaint tins on top shelf.\n");
    const readBack = await store.readNote("garden-shed.md");
    expect(readBack).toBe("# Garden Shed\n\nPaint tins on top shelf.\n");
  });

  it("persists calibrated layer anchor cleanly and rejects invalid anchor without modifying disk", async () => {
    const layerPath = path.join(dataDir, "layers/floor-upper.json");
    const newAnchor: LayerAnchor = {
      x: 0.53,
      y: 0.745,
      width: 0.145,
      height: 0.142,
      rotationDeg: 16.25
    };

    const updatedLayer = await store.updateLayerAnchor("floor-upper", newAnchor);
    expect(updatedLayer.anchor).toEqual(newAnchor);

    const raw = await fs.readFile(layerPath, "utf8");
    const parsed = JSON.parse(raw);
    expect(raw).toBe(`${JSON.stringify(parsed, null, 2)}\n`);
    expect(parsed.anchor).toEqual(newAnchor);

    const beforeInvalid = await fs.readFile(layerPath);
    await expect(
      store.updateLayerAnchor("floor-upper", {
        x: -0.1,
        y: 0.5,
        width: 0.2,
        height: 0.2,
        rotationDeg: 0
      })
    ).rejects.toBeInstanceOf(ValidationError);

    const afterInvalid = await fs.readFile(layerPath);
    expect(afterInvalid.equals(beforeInvalid)).toBe(true);
  });

  it("seedDemoIfEmpty populates an empty dir without overwriting an already-populated dir", async () => {
    const emptyDir = path.join(tempRoot, "empty-data");
    const emptyStore = new DataPackStore(emptyDir);

    const seeded = await emptyStore.seedDemoIfEmpty(DEMO_DATA_DIR);
    expect(seeded).toBe(true);
    const seededManifest = await fs.readFile(path.join(emptyDir, "manifest.json"), "utf8");
    expect(seededManifest).toContain("14 Oakwood Close");

    // Mutate manifest slightly and ensure re-seeding does NOT overwrite
    const customManifest = JSON.stringify({ custom: true });
    await fs.writeFile(path.join(emptyDir, "manifest.json"), customManifest, "utf8");

    const seededAgain = await emptyStore.seedDemoIfEmpty(DEMO_DATA_DIR);
    expect(seededAgain).toBe(false);
    expect(await fs.readFile(path.join(emptyDir, "manifest.json"), "utf8")).toBe(customManifest);
  });
});
