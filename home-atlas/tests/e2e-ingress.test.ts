import fsSync from "node:fs";
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HomeAssistantClient, createApp } from "@home-atlas/server";
import type { BootstrapPayload, Entity } from "@home-atlas/shared";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ADDON_DIR = path.resolve(__dirname, "..");
const DEMO_DATA_DIR = path.join(ADDON_DIR, "demo-data");
const WEB_DIST_DIR = path.join(ADDON_DIR, "packages", "web", "dist");
const SERVER_DIST_ENTRY = path.join(ADDON_DIR, "packages", "server", "dist", "index.js");
const INGRESS_PREFIX = "/api/hassio_ingress/test_token";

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
        server.closeAllConnections?.();
        server.close((err) => (err ? reject(err) : resolve()));
      })
  };
}

function createIngressProxyApp(upstreamBaseUrl: string): express.Express {
  const upstreamUrl = new URL(upstreamBaseUrl);
  const proxyApp = express();
  proxyApp.disable("x-powered-by");

  proxyApp.use(INGRESS_PREFIX, (req, res, next) => {
    const forwardPath = req.url.startsWith("/") ? req.url : `/${req.url}`;
    const headers: http.OutgoingHttpHeaders = { ...req.headers };
    delete headers.host;
    headers["x-ingress-path"] = INGRESS_PREFIX;
    if (req.headers.host) {
      headers["x-forwarded-host"] = req.headers.host;
    }

    const proxyReq = http.request(
      {
        hostname: upstreamUrl.hostname,
        port: upstreamUrl.port,
        path: forwardPath,
        method: req.method,
        headers
      },
      (proxyRes) => {
        res.status(proxyRes.statusCode ?? 502);
        for (const [key, value] of Object.entries(proxyRes.headers)) {
          if (value !== undefined) {
            res.setHeader(key, value);
          }
        }
        proxyRes.pipe(res);
      }
    );

    proxyReq.on("error", next);
    req.pipe(proxyReq);
  });

  proxyApp.use((_req, res) => {
    res.status(404).json({ error: "Root path leaked outside HA Ingress prefix" });
  });

  return proxyApp;
}

describe("Production bundle & HA Supervisor Ingress E2E", () => {
  let tempRoot: string;
  let dataDir: string;
  let cleanups: Array<() => Promise<void>> = [];

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "home-atlas-e2e-ingress-"));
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

  it("has built web dist and server dist resolving default runtime directories cleanly", () => {
    expect(fsSync.existsSync(path.join(WEB_DIST_DIR, "index.html"))).toBe(true);
    expect(fsSync.existsSync(SERVER_DIST_ENTRY)).toBe(true);

    const serverDistDir = path.dirname(SERVER_DIST_ENTRY);
    expect(path.resolve(serverDistDir, "../../web/dist")).toBe(WEB_DIST_DIR);
    expect(path.resolve(serverDistDir, "../../../demo-data")).toBe(DEMO_DATA_DIR);
  });

  it("serves HTML, relative assets, bootstrap, SVGs, entity mutations, notes, and JSON 404s behind HA Ingress", async () => {
    expect(fsSync.existsSync(path.join(WEB_DIST_DIR, "index.html"))).toBe(true);

    const instance = await createApp({
      dataDir,
      webDistDir: WEB_DIST_DIR,
      haClient: new HomeAssistantClient({ supervisorToken: "", haUrl: "", haToken: "" }),
      enableWatcher: false
    });
    cleanups.push(instance.close);

    const upstream = await startHttpServer(instance.app);
    cleanups.push(upstream.close);

    const proxy = await startHttpServer(createIngressProxyApp(upstream.baseUrl));
    cleanups.push(proxy.close);

    const ingressBase = `${proxy.baseUrl}${INGRESS_PREFIX}/`;

    // 1. Entry HTML via Ingress prefix
    const indexRes = await fetch(ingressBase);
    expect(indexRes.status).toBe(200);
    expect(indexRes.headers.get("content-type")).toContain("text/html");
    const html = await indexRes.text();

    const scriptSrcs = Array.from(html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)).map(
      (m) => m[1]
    );
    const linkHrefs = Array.from(html.matchAll(/<link\b[^>]*\bhref=["']([^"']+)["']/gi)).map(
      (m) => m[1]
    );

    expect(scriptSrcs.length).toBeGreaterThan(0);
    expect(linkHrefs.length).toBeGreaterThan(0);

    for (const ref of [...scriptSrcs, ...linkHrefs]) {
      expect(ref.startsWith("./")).toBe(true);
      expect(ref.startsWith("/")).toBe(false);
    }

    // 2. Fetch every referenced JS and CSS asset through Ingress and scan JS bundles for root /api/ leaks
    for (const scriptRel of scriptSrcs) {
      const assetUrl = new URL(scriptRel, ingressBase).toString();
      expect(assetUrl.startsWith(ingressBase)).toBe(true);
      const res = await fetch(assetUrl);
      expect(res.status).toBe(200);
      const jsBody = await res.text();
      expect(jsBody).not.toMatch(/["'`]\/api\//);
      expect(jsBody).not.toMatch(/["'`]\/assets\//);
      expect(jsBody).toContain("./api/bootstrap");
    }

    for (const linkRel of linkHrefs) {
      const assetUrl = new URL(linkRel, ingressBase).toString();
      expect(assetUrl.startsWith(ingressBase)).toBe(true);
      const res = await fetch(assetUrl);
      expect(res.status).toBe(200);
      const cssBody = await res.text();
      expect(cssBody.length).toBeGreaterThan(0);
      expect(cssBody).not.toMatch(/url\(\s*["']?\/assets\//);
    }

    // 3. Bootstrap returns 8 demo houses, 3 layers, and 5 collections
    const bootRes = await fetch(new URL("./api/bootstrap", ingressBase));
    expect(bootRes.status).toBe(200);
    expect(bootRes.headers.get("content-type")).toContain("application/json");
    const bootstrap = (await bootRes.json()) as BootstrapPayload;

    expect(bootstrap.manifest.homeEntityId).toBe("house-14");
    expect(bootstrap.layers).toHaveLength(3);
    expect(bootstrap.manifest.collections).toHaveLength(5);
    expect(Object.keys(bootstrap.entities)).toHaveLength(5);
    expect(bootstrap.entities.houses).toHaveLength(8);

    // 4. SVG layer assets load with image/svg+xml
    for (const svgAsset of ["street-satellite.svg", "floor-upper.svg"]) {
      const svgRes = await fetch(new URL(`./api/assets/${svgAsset}`, ingressBase));
      expect(svgRes.status).toBe(200);
      expect(svgRes.headers.get("content-type")).toContain("image/svg+xml");
      const svgText = await svgRes.text();
      expect(svgText).toContain("<svg");
    }

    // 5. PUT entity edit persists atomically and reads back cleanly via bootstrap
    const house14 = bootstrap.entities.houses.find((h) => h.id === "house-14");
    expect(house14).toBeDefined();

    const updatedHouse14: Entity = {
      ...house14!,
      fields: {
        ...house14!.fields,
        pets: "Maple (spaniel) — Ingress verified"
      },
      updatedAt: "2026-12-19T13:55:00Z"
    };

    const putRes = await fetch(new URL("./api/entities/houses/house-14", ingressBase), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updatedHouse14)
    });
    expect(putRes.status).toBe(200);
    const savedEntity = (await putRes.json()) as Entity;
    expect(savedEntity.fields.pets).toBe("Maple (spaniel) — Ingress verified");

    const bootAfterRes = await fetch(new URL("./api/bootstrap", ingressBase));
    expect(bootAfterRes.status).toBe(200);
    const bootAfter = (await bootAfterRes.json()) as BootstrapPayload;
    const house14After = bootAfter.entities.houses.find((h) => h.id === "house-14");
    expect(house14After?.fields.pets).toBe("Maple (spaniel) — Ingress verified");

    const entitiesDirFiles = await fs.readdir(path.join(dataDir, "entities"));
    expect(entitiesDirFiles.some((name) => name.includes(".tmp"))).toBe(false);

    // 6. Notes endpoint returns 200 and unknown /api/* route returns JSON 404 (not SPA HTML)
    const noteRes = await fetch(new URL("./api/notes/house-14.md", ingressBase));
    expect(noteRes.status).toBe(200);
    const noteJson = (await noteRes.json()) as { name: string; content: string };
    expect(noteJson.name).toBe("house-14.md");
    expect(noteJson.content).toContain("14 Oakwood Close");

    const unknownApiRes = await fetch(new URL("./api/unknown-route", ingressBase));
    expect(unknownApiRes.status).toBe(404);
    expect(unknownApiRes.headers.get("content-type")).toContain("application/json");
    const unknownBody = (await unknownApiRes.json()) as { error: string; code: string };
    expect(unknownBody.code).toBe("NOT_FOUND");
  });
});
