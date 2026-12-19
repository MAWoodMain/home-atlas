import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import type { AddressInfo } from "node:net";
import { zipSync } from "fflate";
import tarStream from "tar-stream";
import type { BootstrapPayload } from "@home-atlas/shared";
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

interface TarEntrySpec {
  name: string;
  content?: string | Buffer;
  type?: "file" | "directory" | "symlink";
  linkname?: string;
}

async function buildTarGz(entries: TarEntrySpec[]): Promise<Buffer> {
  const pack = tarStream.pack();
  const gzip = zlib.createGzip();

  const chunksPromise = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    gzip.on("data", (c: Buffer) => chunks.push(c));
    gzip.on("end", () => resolve(Buffer.concat(chunks)));
    gzip.on("error", reject);
    pack.on("error", reject);
  });

  pack.pipe(gzip);

  for (const entry of entries) {
    const type = entry.type ?? "file";
    const buf =
      entry.content === undefined
        ? Buffer.alloc(0)
        : Buffer.isBuffer(entry.content)
          ? entry.content
          : Buffer.from(entry.content, "utf8");

    await new Promise<void>((resolve, reject) => {
      const header = {
        name: entry.name,
        type,
        linkname: entry.linkname,
        size: type === "file" ? buf.length : 0
      };
      const done = (err?: Error | null) => {
        if (err) reject(err);
        else resolve();
      };
      if (type === "file") {
        pack.entry(header, buf, done);
      } else {
        pack.entry(header, done);
      }
    });
  }

  pack.finalize();
  return chunksPromise;
}

async function snapshotDirBytes(dir: string): Promise<Map<string, Buffer>> {
  const out = new Map<string, Buffer>();
  const walk = async (current: string) => {
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      const rel = path.relative(dir, full).split(path.sep).join("/");
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        out.set(rel, await fs.readFile(full));
      }
    }
  };
  await walk(dir);
  return out;
}

function expectSnapshotsEqual(a: Map<string, Buffer>, b: Map<string, Buffer>): void {
  expect(Array.from(a.keys()).sort()).toEqual(Array.from(b.keys()).sort());
  for (const [key, bytes] of a.entries()) {
    expect(b.get(key)?.equals(bytes)).toBe(true);
  }
}

describe("Data Pack Archive Import / Export & Single Asset Upload", () => {
  let tempRoot: string;
  let dataDir: string;
  let cleanups: Array<() => Promise<void>> = [];

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "home-atlas-datapack-"));
    dataDir = path.join(tempRoot, "data");
    await fs.cp(DEMO_DATA_DIR, dataDir, { recursive: true });
    cleanups = [];
  });

  afterEach(async () => {
    for (const fn of cleanups.reverse()) {
      await fn();
    }
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it("merges a .tar.gz updating a single asset + layer while preserving untouched notes & houses", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);
    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const originalHouses = await fs.readFile(path.join(dataDir, "entities/houses.json"));
    const originalNote = await fs.readFile(path.join(dataDir, "notes/house-14.md"));

    const floorUpperRaw = await fs.readFile(path.join(dataDir, "layers/floor-upper.json"), "utf8");
    const floorUpperJson = JSON.parse(floorUpperRaw) as Record<string, unknown>;
    floorUpperJson.label = "Upper Floor (Merged)";

    const updatedSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#abc"/></svg>';
    const archive = await buildTarGz([
      { name: "assets/floor-upper.svg", content: updatedSvg },
      { name: "layers/floor-upper.json", content: JSON.stringify(floorUpperJson, null, 2) }
    ]);

    const res = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/gzip",
        "x-filename": "partial-update.tar.gz"
      },
      body: new Uint8Array(archive)
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      mode: string;
      filesImported: string[];
      bootstrap: BootstrapPayload;
    };
    expect(body.ok).toBe(true);
    expect(body.mode).toBe("merge");
    expect(body.filesImported).toEqual(["assets/floor-upper.svg", "layers/floor-upper.json"]);
    expect(body.bootstrap.layers.find((l) => l.id === "floor-upper")?.label).toBe(
      "Upper Floor (Merged)"
    );

    expect(await fs.readFile(path.join(dataDir, "assets/floor-upper.svg"), "utf8")).toBe(updatedSvg);
    expect((await fs.readFile(path.join(dataDir, "entities/houses.json"))).equals(originalHouses)).toBe(true);
    expect((await fs.readFile(path.join(dataDir, "notes/house-14.md"))).equals(originalNote)).toBe(true);
  });

  it("merges a .zip archive with a single wrapper folder stripped cleanly", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);
    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const manifestRaw = await fs.readFile(path.join(dataDir, "manifest.json"), "utf8");
    const manifestJson = JSON.parse(manifestRaw) as Record<string, unknown>;
    manifestJson.title = "14 Oakwood Close — ZIP Merged";

    const updatedBinsMd = "# Bin Collection Notes\n\nUpdated via ZIP.\n";
    const zipBytes = zipSync({
      "home-atlas-data/manifest.json": new TextEncoder().encode(
        JSON.stringify(manifestJson, null, 2)
      ),
      "home-atlas-data/notes/bins.md": new TextEncoder().encode(updatedBinsMd)
    });

    const res = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/zip",
        "x-filename": "pack.zip"
      },
      body: new Uint8Array(zipBytes)
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      filesImported: string[];
      bootstrap: BootstrapPayload;
    };
    expect(body.ok).toBe(true);
    expect(body.filesImported).toEqual(["manifest.json", "notes/bins.md"]);
    expect(body.bootstrap.manifest.title).toBe("14 Oakwood Close — ZIP Merged");
    expect(await fs.readFile(path.join(dataDir, "notes/bins.md"), "utf8")).toBe(updatedBinsMd);
  });

  it("supports full replace mode and removes stale files from dataDir", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);
    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    // Confirm demo-data has multiple layers and notes before replace
    expect(await fs.stat(path.join(dataDir, "notes/bins.md"))).toBeTruthy();
    expect(await fs.stat(path.join(dataDir, "layers/floor-ground.json"))).toBeTruthy();

    const minimalManifest = {
      version: 1,
      title: "Replaced Minimal Atlas",
      defaultLayerId: "street",
      homeEntityId: "house-1",
      zoomTransitions: { peelStartScale: 2.5, peelFullScale: 4.0 },
      layers: ["layers/street.json"],
      collections: [
        {
          id: "houses",
          label: "Houses",
          layerScope: "street",
          file: "entities/houses.json"
        }
      ]
    };
    const minimalLayer = {
      id: "street",
      label: "Minimal Street",
      kind: "base",
      levelGroup: "exterior",
      dimensions: { width: 800, height: 600 },
      asset: "assets/street-minimal.svg"
    };
    const minimalHouses = {
      collection: "houses",
      entities: [
        {
          id: "house-1",
          collection: "houses",
          title: "1 Minimal Way",
          shortLabel: "No. 1",
          isHome: true,
          layerId: "street",
          position: { x: 0.5, y: 0.5 },
          category: "home",
          tags: ["home"],
          fields: {},
          updatedAt: "2026-12-19T12:00:00Z"
        }
      ]
    };
    const minimalSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"/>';

    const archive = await buildTarGz([
      { name: "my-export/manifest.json", content: JSON.stringify(minimalManifest, null, 2) },
      { name: "my-export/layers/street.json", content: JSON.stringify(minimalLayer, null, 2) },
      { name: "my-export/entities/houses.json", content: JSON.stringify(minimalHouses, null, 2) },
      { name: "my-export/assets/street-minimal.svg", content: minimalSvg }
    ]);

    const res = await fetch(`${srv.baseUrl}/api/datapack/import?mode=replace`, {
      method: "POST",
      headers: {
        "Content-Type": "application/gzip",
        "x-filename": "minimal.tgz"
      },
      body: new Uint8Array(archive)
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      mode: string;
      bootstrap: BootstrapPayload;
    };
    expect(body.ok).toBe(true);
    expect(body.mode).toBe("replace");
    expect(body.bootstrap.manifest.title).toBe("Replaced Minimal Atlas");
    expect(body.bootstrap.layers).toHaveLength(1);

    // Stale files must be removed
    await expect(fs.stat(path.join(dataDir, "notes/bins.md"))).rejects.toThrow();
    await expect(fs.stat(path.join(dataDir, "layers/floor-ground.json"))).rejects.toThrow();
    await expect(fs.stat(path.join(dataDir, "entities/rooms.json"))).rejects.toThrow();
    await expect(fs.stat(path.join(dataDir, "assets/floor-upper.svg"))).rejects.toThrow();
    // New files exist
    expect(await fs.readFile(path.join(dataDir, "assets/street-minimal.svg"), "utf8")).toBe(
      minimalSvg
    );
  });

  it("rejects invalid manifest/schema or broken referential integrity with HTTP 400 and leaves dataDir byte-for-byte unchanged", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);
    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const beforeSnapshot = await snapshotDirBytes(dataDir);

    // Invalid manifest (peelFullScale <= peelStartScale, missing homeEntityId, etc.)
    const badManifest = {
      version: 1,
      title: "",
      defaultLayerId: "missing-layer",
      homeEntityId: "missing-home",
      zoomTransitions: { peelStartScale: 4.0, peelFullScale: 2.0 },
      layers: ["layers/street.json"],
      collections: []
    };

    const badArchive = await buildTarGz([
      { name: "manifest.json", content: JSON.stringify(badManifest) }
    ]);

    const res = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: { "x-filename": "bad.tar.gz" },
      body: new Uint8Array(badArchive)
    });

    expect(res.status).toBe(400);
    const errJson = (await res.json()) as { code: string; error: string; details: string[] };
    expect(errJson.code).toBe("VALIDATION_ERROR");
    expect(Array.isArray(errJson.details)).toBe(true);
    expect(errJson.details.some((d) => d.includes("manifest.json"))).toBe(true);

    // Also test cross-collection duplicate entity id referential check
    const housesRaw = await fs.readFile(path.join(dataDir, "entities/houses.json"), "utf8");
    const roomsRaw = await fs.readFile(path.join(dataDir, "entities/rooms.json"), "utf8");
    const housesJson = JSON.parse(housesRaw) as { collection: string; entities: Array<{ id: string }> };
    const roomsJson = JSON.parse(roomsRaw) as { collection: string; entities: Array<{ id: string }> };
    roomsJson.entities[0].id = housesJson.entities[0].id;

    const dupArchive = await buildTarGz([
      { name: "entities/rooms.json", content: JSON.stringify(roomsJson) }
    ]);

    const dupRes = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: { "x-filename": "dup.tar.gz" },
      body: new Uint8Array(dupArchive)
    });
    expect(dupRes.status).toBe(400);
    const dupErr = (await dupRes.json()) as { details: string[] };
    expect(dupErr.details.some((d) => d.includes("duplicate entity id"))).toBe(true);

    const afterSnapshot = await snapshotDirBytes(dataDir);
    expectSnapshotsEqual(beforeSnapshot, afterSnapshot);
  });

  it("rejects path traversal, symlinks, and disallowed paths in archives with HTTP 400 without touching dataDir", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);
    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const beforeSnapshot = await snapshotDirBytes(dataDir);

    // 1. Path traversal in tar
    const traversalTar = await buildTarGz([
      { name: "../evil.txt", content: "pwned" }
    ]);
    const traversalRes = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: { "x-filename": "traversal.tar.gz" },
      body: new Uint8Array(traversalTar)
    });
    expect(traversalRes.status).toBe(400);

    // 2. Symlink entry in tar
    const symlinkTar = await buildTarGz([
      { name: "notes/link.md", type: "symlink", linkname: "/etc/passwd" }
    ]);
    const symlinkRes = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: { "x-filename": "symlink.tar.gz" },
      body: new Uint8Array(symlinkTar)
    });
    expect(symlinkRes.status).toBe(400);

    // 3. Disallowed file path (evil.sh) in zip
    const disallowedZip = zipSync({
      "evil.sh": new TextEncoder().encode("#!/bin/sh\necho pwned\n")
    });
    const disallowedRes = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: { "x-filename": "evil.zip" },
      body: new Uint8Array(disallowedZip)
    });
    expect(disallowedRes.status).toBe(400);

    // 4. Path traversal inside zip
    const traversalZip = zipSync({
      "assets/../../evil.svg": new TextEncoder().encode("<svg/>")
    });
    const traversalZipRes = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: { "x-filename": "bad.zip" },
      body: new Uint8Array(traversalZip)
    });
    expect(traversalZipRes.status).toBe(400);

    // 5. Too many entries (> 1000) rejected cleanly
    const tooManyFiles: Record<string, Uint8Array> = {};
    for (let i = 0; i < 1001; i += 1) {
      tooManyFiles[`notes/n-${i}.md`] = new TextEncoder().encode("# note");
    }
    const bombZip = zipSync(tooManyFiles);
    const bombRes = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: { "x-filename": "many.zip" },
      body: new Uint8Array(bombZip)
    });
    expect(bombRes.status).toBe(400);

    const afterSnapshot = await snapshotDirBytes(dataDir);
    expectSnapshotsEqual(beforeSnapshot, afterSnapshot);
  });

  it("exports live dataDir via GET /api/datapack/export as a valid .tar.gz that can be re-imported cleanly", async () => {
    const instance1 = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance1.close);
    const srv1 = await startHttpServer(instance1.app);
    cleanups.push(srv1.close);

    const exportRes = await fetch(`${srv1.baseUrl}/api/datapack/export`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get("content-type")).toContain("application/gzip");
    expect(exportRes.headers.get("content-disposition")).toContain("home-atlas-data.tar.gz");

    const exportedBytes = Buffer.from(await exportRes.arrayBuffer());
    expect(exportedBytes[0]).toBe(0x1f);
    expect(exportedBytes[1]).toBe(0x8b);

    // Re-import into a brand-new empty dataDir in replace mode
    const dataDir2 = path.join(tempRoot, "data2");
    await fs.mkdir(dataDir2, { recursive: true });
    const instance2 = await createApp({
      dataDir: dataDir2,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance2.close);
    const srv2 = await startHttpServer(instance2.app);
    cleanups.push(srv2.close);

    const reimportRes = await fetch(`${srv2.baseUrl}/api/datapack/import?mode=replace`, {
      method: "POST",
      headers: { "x-filename": "home-atlas-data.tar.gz" },
      body: new Uint8Array(exportedBytes)
    });
    expect(reimportRes.status).toBe(200);
    const reimportBody = (await reimportRes.json()) as {
      ok: boolean;
      bootstrap: BootstrapPayload;
    };
    expect(reimportBody.ok).toBe(true);
    expect(reimportBody.bootstrap.manifest.homeEntityId).toBe("house-14");

    const snap1 = await snapshotDirBytes(dataDir);
    const snap2 = await snapshotDirBytes(dataDir2);
    expectSnapshotsEqual(snap1, snap2);
  });

  it("uploads single assets atomically via PUT /api/assets/:filename, notifies SSE, and rejects unsafe filenames", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);
    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    // Connect SSE listener
    const sseController = new AbortController();
    const sseRes = await fetch(`${srv.baseUrl}/api/events`, { signal: sseController.signal });
    expect(sseRes.status).toBe(200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let sseBuf = "";
    const waitForSse = async (match: string) => {
      const deadline = Date.now() + 2000;
      while (!sseBuf.includes(match)) {
        if (Date.now() > deadline) {
          throw new Error(`Timed out waiting for SSE "${match}". Got:\n${sseBuf}`);
        }
        const { value, done } = await reader.read();
        if (done) break;
        sseBuf += decoder.decode(value, { stream: true });
      }
    };
    await waitForSse(": connected");

    const newSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
    const putRes = await fetch(`${srv.baseUrl}/api/assets/floor-upper.svg`, {
      method: "PUT",
      headers: { "Content-Type": "image/svg+xml" },
      body: newSvg
    });
    expect(putRes.status).toBe(200);
    const putJson = (await putRes.json()) as { ok: boolean; asset: string; bytes: number };
    expect(putJson).toEqual({
      ok: true,
      asset: "assets/floor-upper.svg",
      bytes: Buffer.byteLength(newSvg, "utf8")
    });
    expect(await fs.readFile(path.join(dataDir, "assets/floor-upper.svg"), "utf8")).toBe(newSvg);

    await waitForSse("assets/floor-upper.svg");
    sseController.abort();

    // Unsafe filenames must return HTTP 400
    const badEncodedRes = await fetch(`${srv.baseUrl}/api/assets/..%2Fevil.svg`, {
      method: "PUT",
      body: "<svg/>"
    });
    expect(badEncodedRes.status).toBe(400);

    const badExtRes = await fetch(`${srv.baseUrl}/api/assets/script.js`, {
      method: "PUT",
      body: "console.log(1)"
    });
    expect(badExtRes.status).toBe(400);

    const hiddenRes = await fetch(`${srv.baseUrl}/api/assets/.hidden.svg`, {
      method: "PUT",
      body: "<svg/>"
    });
    expect(hiddenRes.status).toBe(400);
  });

  it("imports standard ./ prefixed tar archives (tar -C dir .) while still rejecting ./.env and ../evil.txt", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);
    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const manifestRaw = await fs.readFile(path.join(dataDir, "manifest.json"), "utf8");
    const manifestJson = JSON.parse(manifestRaw) as Record<string, unknown>;
    manifestJson.title = "14 Oakwood Close — DotSlash Tar";
    const updatedNote = "# Dot-slash tar import\n\nWorks seamlessly.\n";

    const dotSlashTar = await buildTarGz([
      { name: "./", type: "directory" },
      { name: "./notes/", type: "directory" },
      { name: "./manifest.json", content: JSON.stringify(manifestJson, null, 2) },
      { name: "./notes/bins.md", content: updatedNote }
    ]);

    const res = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/gzip",
        "x-filename": "dot-slash.tar.gz"
      },
      body: new Uint8Array(dotSlashTar)
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      filesImported: string[];
      bootstrap: BootstrapPayload;
    };
    expect(body.ok).toBe(true);
    expect(body.filesImported).toEqual(["manifest.json", "notes/bins.md"]);
    expect(body.bootstrap.manifest.title).toBe("14 Oakwood Close — DotSlash Tar");
    expect(await fs.readFile(path.join(dataDir, "notes/bins.md"), "utf8")).toBe(updatedNote);

    const beforeSnapshot = await snapshotDirBytes(dataDir);

    const dotEnvTar = await buildTarGz([
      { name: "./", type: "directory" },
      { name: "./.env", content: "HA_TOKEN=secret\n" }
    ]);
    const dotEnvRes = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: { "x-filename": "dotenv.tar.gz" },
      body: new Uint8Array(dotEnvTar)
    });
    expect(dotEnvRes.status).toBe(400);

    const traversalTar = await buildTarGz([
      { name: "./", type: "directory" },
      { name: "../evil.txt", content: "pwned" }
    ]);
    const traversalRes = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: { "x-filename": "traversal.tar.gz" },
      body: new Uint8Array(traversalTar)
    });
    expect(traversalRes.status).toBe(400);

    const afterSnapshot = await snapshotDirBytes(dataDir);
    expectSnapshotsEqual(beforeSnapshot, afterSnapshot);
  });

  it("rejects forged ZIPs (mismatched stored size and deflated bomb with originalSize=0) with HTTP 400", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);
    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const forgeSingleEntryOriginalSize = (zipBytes: Uint8Array, newOriginalSize: number): Buffer => {
      const buf = Buffer.from(zipBytes);
      const eocdOffset = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
      expect(eocdOffset).toBeGreaterThanOrEqual(0);
      const cdOffset = buf.readUInt32LE(eocdOffset + 16);
      expect(buf.readUInt32LE(cdOffset)).toBe(0x02014b50);
      const lfhOffset = buf.readUInt32LE(cdOffset + 42);
      expect(buf.readUInt32LE(lfhOffset)).toBe(0x04034b50);
      buf.writeUInt32LE(newOriginalSize, cdOffset + 24);
      buf.writeUInt32LE(newOriginalSize, lfhOffset + 22);
      return buf;
    };

    // 1. Stored entry (compression=0) with forged originalSize=0 while compressed/stored size > 0
    const storedZip = zipSync(
      {
        "notes/bins.md": new TextEncoder().encode("# Stored entry with non-zero payload\n")
      },
      { level: 0 }
    );
    const forgedStoredZip = forgeSingleEntryOriginalSize(storedZip, 0);
    const storedRes = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: { "x-filename": "forged-stored.zip" },
      body: new Uint8Array(forgedStoredZip)
    });
    expect(storedRes.status).toBe(400);

    // 2. Deflated bomb (>150 MiB zeros compressed to ~150 KiB) with forged originalSize=0
    const oversizedPayload = new Uint8Array(151 * 1024 * 1024);
    const deflatedZip = zipSync(
      {
        "notes/bomb.md": oversizedPayload
      },
      { level: 6 }
    );
    const forgedBombZip = forgeSingleEntryOriginalSize(deflatedZip, 0);
    const bombRes = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: { "x-filename": "forged-bomb.zip" },
      body: new Uint8Array(forgedBombZip)
    });
    expect(bombRes.status).toBe(400);
  });

  it("sets nosniff and sandbox CSP headers on GET /api/assets/:filename", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);
    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const res = await fetch(`${srv.baseUrl}/api/assets/floor-upper.svg`);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  });

  it("accepts POST /api/datapack/import with Content-Type: text/plain and rejects symlinked assets/ dir with 403 SafePathError", async () => {
    const instance = await createApp({
      dataDir,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);
    const srv = await startHttpServer(instance.app);
    cleanups.push(srv.close);

    const updatedNote = "# Text content-type upload\n\nRaw bytes preserved.\n";
    const archive = await buildTarGz([
      { name: "notes/bins.md", content: updatedNote }
    ]);

    const textCtRes = await fetch(`${srv.baseUrl}/api/datapack/import?mode=merge`, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain",
        "x-filename": encodeURIComponent("résumé-pack.tar.gz")
      },
      body: new Uint8Array(archive)
    });
    expect(textCtRes.status).toBe(200);
    expect(await fs.readFile(path.join(dataDir, "notes/bins.md"), "utf8")).toBe(updatedNote);

    // Replace dataDir/assets with a symlink pointing outside dataDir
    const outsideDir = path.join(tempRoot, "outside-assets");
    await fs.mkdir(outsideDir, { recursive: true });
    await fs.rm(path.join(dataDir, "assets"), { recursive: true, force: true });
    await fs.symlink(outsideDir, path.join(dataDir, "assets"));

    const manifestBefore = await fs.readFile(path.join(dataDir, "manifest.json"), "utf8");
    const minimalManifest = {
      version: 1,
      title: "Should Not Commit",
      defaultLayerId: "street",
      homeEntityId: "house-1",
      zoomTransitions: { peelStartScale: 2.5, peelFullScale: 4.0 },
      layers: ["layers/street.json"],
      collections: [
        {
          id: "houses",
          label: "Houses",
          layerScope: "street",
          file: "entities/houses.json"
        }
      ]
    };
    const minimalLayer = {
      id: "street",
      label: "Minimal Street",
      kind: "base",
      levelGroup: "exterior",
      dimensions: { width: 800, height: 600 },
      asset: "assets/street-minimal.svg"
    };
    const minimalHouses = {
      collection: "houses",
      entities: [
        {
          id: "house-1",
          collection: "houses",
          title: "1 Minimal Way",
          shortLabel: "No. 1",
          isHome: true,
          layerId: "street",
          position: { x: 0.5, y: 0.5 },
          category: "home",
          tags: ["home"],
          fields: {},
          updatedAt: "2026-12-19T12:00:00Z"
        }
      ]
    };

    const assetArchive = await buildTarGz([
      { name: "manifest.json", content: JSON.stringify(minimalManifest, null, 2) },
      { name: "layers/street.json", content: JSON.stringify(minimalLayer, null, 2) },
      { name: "entities/houses.json", content: JSON.stringify(minimalHouses, null, 2) },
      { name: "assets/street-minimal.svg", content: '<svg xmlns="http://www.w3.org/2000/svg"/>' }
    ]);

    const symlinkDirRes = await fetch(`${srv.baseUrl}/api/datapack/import?mode=replace`, {
      method: "POST",
      headers: {
        "Content-Type": "application/gzip",
        "x-filename": "symlink-target.tar.gz"
      },
      body: new Uint8Array(assetArchive)
    });
    expect(symlinkDirRes.status).toBe(403);
    const errBody = (await symlinkDirRes.json()) as { code: string };
    expect(errBody.code).toBe("SAFE_PATH_ERROR");
    expect(await fs.readdir(outsideDir)).toEqual([]);
    expect(await fs.readFile(path.join(dataDir, "manifest.json"), "utf8")).toBe(manifestBefore);
  });
});
