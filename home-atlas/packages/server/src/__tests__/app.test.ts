import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { BootstrapPayload, Entity, HaStatesResponse } from "@home-atlas/shared";
import { createApp } from "../app.js";
import { HomeAssistantClient } from "../haClient.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_DATA_DIR = path.resolve(__dirname, "../../../../demo-data");

async function startHttpServer(handler: http.RequestListener): Promise<{
  server: http.Server;
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  return {
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      })
  };
}

function rawHttpGet(baseUrl: string, rawPath: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const url = new URL(baseUrl);
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: rawPath,
        method: "GET"
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8")
          });
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

describe("Home Atlas Express API", () => {
  let tempRoot: string;
  let dataDir: string;
  let webDistDir: string;
  let cleanups: Array<() => Promise<void>> = [];

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "home-atlas-app-"));
    dataDir = path.join(tempRoot, "data");
    webDistDir = path.join(tempRoot, "web-dist");
    await fs.cp(DEMO_DATA_DIR, dataDir, { recursive: true });
    await fs.mkdir(webDistDir, { recursive: true });
    await fs.writeFile(
      path.join(webDistDir, "index.html"),
      "<!doctype html><html><body>Home Atlas</body></html>",
      "utf8"
    );
    cleanups = [];
  });

  afterEach(async () => {
    for (const fn of cleanups.reverse()) {
      await fn();
    }
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it("serves health, bootstrap, static web SPA fallback, and 404s unknown /api/* routes", async () => {
    const instance = await createApp({
      dataDir,
      webDistDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);

    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { ok: boolean; haConnected: boolean };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.haConnected).toBe(false);

    const bootRes = await fetch(`${srv.baseUrl}/api/bootstrap`);
    expect(bootRes.status).toBe(200);
    const boot = (await bootRes.json()) as BootstrapPayload;
    expect(boot.manifest.homeEntityId).toBe("house-14");
    expect(boot.layers).toHaveLength(3);
    expect(boot.capabilities.writable).toBe(true);

    // Unknown /api/* must return 404 JSON, never SPA index.html
    const missingApiRes = await fetch(`${srv.baseUrl}/api/does-not-exist`);
    expect(missingApiRes.status).toBe(404);

    // Non-API route falls back to index.html
    const spaRes = await fetch(`${srv.baseUrl}/some/nested/view`);
    expect(spaRes.status).toBe(200);
    expect(await spaRes.text()).toContain("Home Atlas");
  });

  it("serves assets and rejects path traversal on assets and notes with 400/403", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);

    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const svgRes = await fetch(`${srv.baseUrl}/api/assets/street-satellite.svg`);
    expect(svgRes.status).toBe(200);
    expect(svgRes.headers.get("content-type")).toContain("image/svg+xml");
    expect(await svgRes.text()).toContain("<svg");

    const missingAsset = await fetch(`${srv.baseUrl}/api/assets/does-not-exist.svg`);
    expect(missingAsset.status).toBe(404);

    const traversalRaw = await rawHttpGet(srv.baseUrl, "/api/assets/../../etc/passwd");
    expect([400, 403]).toContain(traversalRaw.status);

    const traversalEncodedRaw = await rawHttpGet(srv.baseUrl, "/api/assets/%2e%2e/manifest.json");
    expect([400, 403]).toContain(traversalEncodedRaw.status);

    const traversalSlashFetch = await fetch(`${srv.baseUrl}/api/assets/..%2fmanifest.json`);
    expect([400, 403]).toContain(traversalSlashFetch.status);

    const noteTraversalGet = await fetch(`${srv.baseUrl}/api/notes/..%2Fmanifest.json`);
    expect(noteTraversalGet.status).toBe(400);

    const noteDotfileGet = await fetch(`${srv.baseUrl}/api/notes/.secret.md`);
    expect(noteDotfileGet.status).toBe(400);

    const noteBadExtPut = await fetch(`${srv.baseUrl}/api/notes/evil.txt`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "nope" })
    });
    expect(noteBadExtPut.status).toBe(400);

    // Symlink inside notes/ pointing outside notes/ must return 403
    const outsideNote = path.join(tempRoot, "outside-secret.md");
    await fs.writeFile(outsideNote, "# Secret\n", "utf8");
    await fs.symlink(outsideNote, path.join(dataDir, "notes", "escape.md"));

    const noteSymlinkGet = await fetch(`${srv.baseUrl}/api/notes/escape.md`);
    expect(noteSymlinkGet.status).toBe(403);
    const noteSymlinkPut = await fetch(`${srv.baseUrl}/api/notes/escape.md`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "overwrite" })
    });
    expect(noteSymlinkPut.status).toBe(403);
  });

  it("serves assets under dot-prefixed DATA_DIR while rejecting dotfiles with 403", async () => {
    const hiddenDataDir = path.join(tempRoot, ".hidden-data-dir", "data");
    const hiddenWebDistDir = path.join(tempRoot, ".hidden-web-dist");
    await fs.cp(DEMO_DATA_DIR, hiddenDataDir, { recursive: true });
    await fs.writeFile(path.join(hiddenDataDir, "assets", ".secret"), "top-secret", "utf8");
    await fs.mkdir(hiddenWebDistDir, { recursive: true });
    await fs.writeFile(
      path.join(hiddenWebDistDir, "index.html"),
      "<!doctype html><html><body>Hidden Dist Atlas</body></html>",
      "utf8"
    );

    const instance = await createApp({
      dataDir: hiddenDataDir,
      webDistDir: hiddenWebDistDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);

    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const assetRes = await fetch(`${srv.baseUrl}/api/assets/street-satellite.svg`);
    expect(assetRes.status).toBe(200);
    expect(await assetRes.text()).toContain("<svg");

    const dotfileRes = await fetch(`${srv.baseUrl}/api/assets/.secret`);
    expect(dotfileRes.status).toBe(403);
    const dotfileBody = (await dotfileRes.json()) as { error: string };
    expect(dotfileBody.error).toBeTruthy();

    const spaRes = await fetch(`${srv.baseUrl}/nested/route`);
    expect(spaRes.status).toBe(200);
    expect(await spaRes.text()).toContain("Hidden Dist Atlas");
  });

  it("returns 413 for oversized JSON payloads and sanitizes unexpected 500 errors", async () => {
    const throwingHaClient = {
      isConfigured: () => {
        throw new Error("Sensitive internal token details");
      },
      fetchStates: async () => ({ connected: false, states: {} })
    } as unknown as HomeAssistantClient;

    const instance = await createApp({
      dataDir,
      haClient: throwingHaClient,
      enableWatcher: false
    });
    cleanups.push(instance.close);

    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const largeValue = "a".repeat(2 * 1024 * 1024 + 1024);
    const payloadTooLargeRes = await fetch(`${srv.baseUrl}/api/entities/houses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: largeValue })
    });
    expect(payloadTooLargeRes.status).toBe(413);
    const tooLargeJson = (await payloadTooLargeRes.json()) as { error: string };
    expect(tooLargeJson.error).toBeTruthy();

    const internalErrRes = await fetch(`${srv.baseUrl}/api/bootstrap`);
    expect(internalErrRes.status).toBe(500);
    const internalErrJson = (await internalErrRes.json()) as { error: string; code: string };
    expect(internalErrJson).toEqual({
      error: "Internal server error",
      code: "INTERNAL_ERROR"
    });
  });

  it("handles entity CRUD, layer anchor calibration, and notes GET/PUT", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);

    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const newHouse: Entity = {
      id: "house-20",
      collection: "houses",
      title: "20 Oakwood Close",
      shortLabel: "No. 20",
      layerId: "street",
      position: { x: 0.2, y: 0.8 },
      category: "neighbour",
      tags: ["neighbour"],
      fields: { houseNumber: "20" },
      updatedAt: "2026-12-19T12:00:00Z"
    };

    const postRes = await fetch(`${srv.baseUrl}/api/entities/houses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(newHouse)
    });
    expect(postRes.status).toBe(201);
    const created = (await postRes.json()) as Entity;
    expect(created.id).toBe("house-20");

    const putRes = await fetch(`${srv.baseUrl}/api/entities/houses/house-20`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...created, shortLabel: "No. 20B" })
    });
    expect(putRes.status).toBe(200);
    expect(((await putRes.json()) as Entity).shortLabel).toBe("No. 20B");

    // Invalid entity write returns 400 and does not corrupt houses.json
    const housesPath = path.join(dataDir, "entities/houses.json");
    const beforeInvalid = await fs.readFile(housesPath, "utf8");
    const badPutRes = await fetch(`${srv.baseUrl}/api/entities/houses/house-20`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...created, position: { x: 5, y: 5 } })
    });
    expect(badPutRes.status).toBe(400);
    expect(await fs.readFile(housesPath, "utf8")).toBe(beforeInvalid);

    const delRes = await fetch(`${srv.baseUrl}/api/entities/houses/house-20`, {
      method: "DELETE"
    });
    expect(delRes.status).toBe(200);

    // Layer anchor calibration
    const layerPut = await fetch(`${srv.baseUrl}/api/layers/floor-ground`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        x: 0.52,
        y: 0.75,
        width: 0.15,
        height: 0.13,
        rotationDeg: 14
      })
    });
    expect(layerPut.status).toBe(200);
    const updatedLayer = (await layerPut.json()) as { anchor: { rotationDeg: number } };
    expect(updatedLayer.anchor.rotationDeg).toBe(14);

    // Notes GET/PUT
    const noteGet = await fetch(`${srv.baseUrl}/api/notes/house-14.md`);
    expect(noteGet.status).toBe(200);
    const noteJson = (await noteGet.json()) as { name: string; content: string };
    expect(noteJson.content).toContain("Water Stopcock");

    const notePut = await fetch(`${srv.baseUrl}/api/notes/new-note.md`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "# New Note\n\nSaved via API.\n" })
    });
    expect(notePut.status).toBe(200);
    const noteGet2 = await fetch(`${srv.baseUrl}/api/notes/new-note.md`);
    expect(((await noteGet2.json()) as { content: string }).content).toContain("Saved via API.");

    // Raw text/markdown note PUT & 404 checks
    const noteMdPut = await fetch(`${srv.baseUrl}/api/notes/new-note.md`, {
      method: "PUT",
      headers: { "content-type": "text/markdown" },
      body: "# Updated Markdown\n"
    });
    expect(noteMdPut.status).toBe(200);
    const noteGet3 = await fetch(`${srv.baseUrl}/api/notes/new-note.md`);
    expect(((await noteGet3.json()) as { content: string }).content).toBe("# Updated Markdown\n");

    expect((await fetch(`${srv.baseUrl}/api/notes/missing.md`)).status).toBe(404);
    expect(
      (
        await fetch(`${srv.baseUrl}/api/layers/unknown-layer`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ x: 0.5, y: 0.5, width: 0.1, height: 0.1, rotationDeg: 0 })
        })
      ).status
    ).toBe(404);
  });

  it("seeds an empty dataDir when seedDemoIfEmpty is true and uses SUPERVISOR_TOKEN when provided", async () => {
    const emptyDataDir = path.join(tempRoot, "auto-seeded");
    const fetchCalls: Array<{ url: string; auth: string | null }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = new Headers(init?.headers);
      fetchCalls.push({ url, auth: headers.get("Authorization") });
      return new Response(
        JSON.stringify({
          entity_id: "sensor.grid_power",
          state: "350",
          attributes: { unit_of_measurement: "W" }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const instance = await createApp({
      dataDir: emptyDataDir,
      demoDataDir: DEMO_DATA_DIR,
      seedDemoIfEmpty: true,
      haClient: new HomeAssistantClient({
        supervisorToken: "sup-secret-token",
        fetchImpl: mockFetch
      }),
      enableWatcher: false
    });
    cleanups.push(instance.close);

    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const bootRes = await fetch(`${srv.baseUrl}/api/bootstrap`);
    expect(bootRes.status).toBe(200);
    const boot = (await bootRes.json()) as BootstrapPayload;
    expect(boot.manifest.homeEntityId).toBe("house-14");
    expect(boot.capabilities.haConnected).toBe(true);

    const haRes = await fetch(`${srv.baseUrl}/api/ha/states?ids=sensor.grid_power`);
    expect(haRes.status).toBe(200);
    const haJson = (await haRes.json()) as HaStatesResponse;
    expect(haJson.connected).toBe(true);
    expect(haJson.states["sensor.grid_power"]?.state).toBe("350");
    expect(fetchCalls).toEqual([
      {
        url: "http://supervisor/core/api/states/sensor.grid_power",
        auth: "Bearer sup-secret-token"
      }
    ]);
  });

  it("proxies HA states when configured, rejects SSRF entity IDs, and falls back offline cleanly", async () => {
    // Mock HA server
    const mockHa = await startHttpServer((req, res) => {
      expect(req.headers.authorization).toBe("Bearer test-ha-token");
      if (req.url === "/api/states/sensor.demo_home_power") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            entity_id: "sensor.demo_home_power",
            state: "512",
            attributes: {
              friendly_name: "Home Power",
              unit_of_measurement: "W"
            },
            last_changed: "2026-12-19T12:00:00Z",
            last_updated: "2026-12-19T12:01:00Z"
          })
        );
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ message: "Entity not found." }));
    });
    cleanups.push(mockHa.close);

    const onlineApp = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({
        haUrl: mockHa.baseUrl,
        haToken: "test-ha-token"
      }),
      enableWatcher: false
    });
    cleanups.push(onlineApp.close);
    const onlineSrv = await startHttpServer(onlineApp.app);
    cleanups.push(onlineSrv.close);

    const okRes = await fetch(
      `${onlineSrv.baseUrl}/api/ha/states?ids=sensor.demo_home_power,sensor.missing`
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as HaStatesResponse;
    expect(okJson.connected).toBe(true);
    expect(okJson.states["sensor.demo_home_power"]).toMatchObject({
      entityId: "sensor.demo_home_power",
      state: "512",
      friendlyName: "Home Power",
      unitOfMeasurement: "W"
    });

    // Reject SSRF/path traversal entity IDs
    const ssrfRes = await fetch(`${onlineSrv.baseUrl}/api/ha/states?ids=../../config`);
    expect(ssrfRes.status).toBe(400);

    // Offline / unreachable HA degrades cleanly without 500
    const offlineApp = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({
        haUrl: "http://127.0.0.1:1",
        haToken: "test-ha-token",
        timeoutMs: 300
      }),
      enableWatcher: false
    });
    cleanups.push(offlineApp.close);
    const offlineSrv = await startHttpServer(offlineApp.app);
    cleanups.push(offlineSrv.close);

    const offlineRes = await fetch(`${offlineSrv.baseUrl}/api/ha/states?ids=sensor.demo_home_power`);
    expect(offlineRes.status).toBe(200);
    const offlineJson = (await offlineRes.json()) as HaStatesResponse;
    expect(offlineJson).toEqual({ connected: false, states: {} });
  });

  it("streams SSE change events on external disk edits and ignores .tmp files", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: true
    });
    cleanups.push(instance.close);

    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const controller = new AbortController();
    const sseRes = await fetch(`${srv.baseUrl}/api/events`, {
      signal: controller.signal
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const waitForEvent = (predicate: (text: string) => boolean, timeoutMs = 3000) =>
      new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`Timed out waiting for SSE event. Buffer:\n${buffer}`));
        }, timeoutMs);

        const pump = async () => {
          try {
            while (true) {
              if (predicate(buffer)) {
                clearTimeout(timer);
                resolve(buffer);
                return;
              }
              const { value, done } = await reader.read();
              if (done) {
                clearTimeout(timer);
                reject(new Error("SSE stream closed unexpectedly"));
                return;
              }
              buffer += decoder.decode(value, { stream: true });
            }
          } catch (err) {
            clearTimeout(timer);
            reject(err);
          }
        };
        void pump();
      });

    // Wait for initial connection comment
    await waitForEvent((txt) => txt.includes(": connected"));

    // Write a .tmp file -> should NOT emit change event
    const tmpFile = path.join(dataDir, "notes", "ignore.tmp");
    await fs.writeFile(tmpFile, "temp", "utf8");
    await new Promise((r) => setTimeout(r, 250));
    expect(buffer).not.toContain("event: change");

    // Write a real note edit -> MUST emit event: change
    await fs.writeFile(path.join(dataDir, "notes", "bins.md"), "# Updated Bins\n", "utf8");
    const finalText = await waitForEvent((txt) => txt.includes("event: change"));
    expect(finalText).toContain("event: change");
    expect(finalText).toContain("bins.md");

    controller.abort();
  });
});
