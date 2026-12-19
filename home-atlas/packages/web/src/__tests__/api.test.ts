// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assetUrl,
  deleteEntity,
  exportDataPackUrl,
  fetchBootstrap,
  fetchHaStates,
  fetchNote,
  importDataPack,
  saveNote,
  subscribeEvents,
  updateLayerAnchor,
  uploadAsset,
  upsertEntity
} from "../api.js";
import type { Entity, LayerAnchor } from "@home-atlas/shared";

describe("@home-atlas/web api client (Ingress safety)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("sets base: './' in vite.config.ts", () => {
    const viteConfigPath = path.resolve(__dirname, "../../vite.config.ts");
    const content = fs.readFileSync(viteConfigPath, "utf8");
    expect(content).toMatch(/base:\s*["']\.\/["']/);
  });

  it("builds strictly relative ./api/assets/... URLs from layer asset paths", () => {
    expect(assetUrl("assets/street-satellite.svg")).toBe("./api/assets/street-satellite.svg");
    expect(assetUrl("assets/street-satellite.svg", 3)).toBe(
      "./api/assets/street-satellite.svg?v=3"
    );
    expect(assetUrl("/assets/street-map.png")).toBe("./api/assets/street-map.png");
    expect(assetUrl("floor-upper.svg")).toBe("./api/assets/floor-upper.svg");
    expect(assetUrl("nested/sub/img.png")).toBe("./api/assets/nested/sub/img.png");
    expect(exportDataPackUrl()).toBe("./api/datapack/export");

    for (const input of [
      "assets/street-satellite.svg",
      "/assets/street-map.png",
      "floor-upper.svg"
    ]) {
      const url = assetUrl(input);
      expect(url.startsWith("./api/")).toBe(true);
      expect(url.startsWith("/api/")).toBe(false);
    }
  });

  it("issues every REST request against strictly relative ./api/... URLs", async () => {
    const calledUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      calledUrls.push(url);
      return new Response(JSON.stringify({ ok: true, connected: false, states: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const sampleEntity: Entity = {
      id: "house-14",
      collection: "houses",
      title: "14 Oakwood Close",
      shortLabel: "No. 14",
      layerId: "street",
      position: { x: 0.5, y: 0.7 },
      category: "home",
      tags: [],
      fields: {},
      updatedAt: "2026-12-19T12:00:00Z"
    };

    const anchor: LayerAnchor = {
      x: 0.525,
      y: 0.74,
      width: 0.14,
      height: 0.14,
      rotationDeg: 15
    };

    await fetchBootstrap();
    await upsertEntity("houses", sampleEntity);
    await upsertEntity("houses", sampleEntity, { create: true });
    await deleteEntity("houses", "house-14");
    await updateLayerAnchor("floor-upper", anchor);
    await fetchNote("notes/house-14.md");
    await saveNote("house-14.md", "# Updated note");
    await fetchHaStates(["sensor.demo_home_power", "sensor.demo_master_temp"]);
    const samplePackFile = new File(["archive-bytes"], "pack.tar.gz", {
      type: "application/gzip"
    });
    const sampleAssetFile = new File(["<svg/>"], "floor-upper.svg", {
      type: "image/svg+xml"
    });
    await importDataPack(samplePackFile, "merge");
    await importDataPack(samplePackFile, "replace");
    await uploadAsset("floor-upper.svg", sampleAssetFile);

    expect(calledUrls).toEqual([
      "./api/bootstrap",
      "./api/entities/houses/house-14",
      "./api/entities/houses",
      "./api/entities/houses/house-14",
      "./api/layers/floor-upper",
      "./api/notes/house-14.md",
      "./api/notes/house-14.md",
      "./api/ha/states?ids=sensor.demo_home_power%2Csensor.demo_master_temp",
      "./api/datapack/import?mode=merge",
      "./api/datapack/import?mode=replace",
      "./api/assets/floor-upper.svg"
    ]);

    for (const url of calledUrls) {
      expect(url.startsWith("./api/")).toBe(true);
      expect(url.startsWith("/api/")).toBe(false);
    }
  });

  it("connects EventSource to relative ./api/events and cleans up on unsubscribe", () => {
    const closeSpy = vi.fn();
    const listeners = new Map<string, (e: MessageEvent) => void>();
    let constructedUrl = "";

    class MockEventSource {
      constructor(url: string) {
        constructedUrl = url;
      }
      addEventListener(type: string, cb: (e: MessageEvent) => void) {
        listeners.set(type, cb);
      }
      close() {
        closeSpy();
      }
    }

    vi.stubGlobal("EventSource", MockEventSource);
    const onEvent = vi.fn();
    const unsubscribe = subscribeEvents(onEvent);

    expect(constructedUrl).toBe("./api/events");
    expect(constructedUrl.startsWith("./api/")).toBe(true);

    const changeListener = listeners.get("change");
    expect(changeListener).toBeDefined();
    changeListener?.(
      new MessageEvent("change", {
        data: JSON.stringify({ at: "2026-12-19T12:00:00Z", path: "entities/rooms.json" })
      })
    );

    expect(onEvent).toHaveBeenCalledWith({
      at: "2026-12-19T12:00:00Z",
      path: "entities/rooms.json"
    });

    unsubscribe();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});
