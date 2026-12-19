import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { HOME_ATLAS_VERSION, type Entity, type LayerAnchor } from "@home-atlas/shared";
import { HomeAssistantClient, isValidHaEntityId } from "./haClient.js";
import {
  DataPackStore,
  NotFoundError,
  SafePathError,
  ValidationError
} from "./store.js";
import { DataPackWatcher, type DataPackChangeListener } from "./watcher.js";
import type { DataPackImportMode } from "./dataPackArchive.js";

export interface CreateAppOptions {
  dataDir: string;
  webDistDir?: string;
  demoDataDir?: string;
  seedDemoIfEmpty?: boolean;
  haClient?: HomeAssistantClient;
  enableWatcher?: boolean;
}

export interface AppInstance {
  app: Express;
  store: DataPackStore;
  close: () => Promise<void>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getClientErrorStatus(err: unknown): number | null {
  if (!isPlainObject(err) && !(err instanceof Error)) {
    return null;
  }
  const record = err as { status?: unknown; statusCode?: unknown };
  const raw =
    typeof record.status === "number"
      ? record.status
      : typeof record.statusCode === "number"
        ? record.statusCode
        : null;
  if (raw !== null && Number.isInteger(raw) && raw >= 400 && raw <= 499) {
    return raw;
  }
  return null;
}

function parseEntityIdsQuery(rawIds: unknown): string[] {
  if (rawIds === undefined || rawIds === null) return [];
  const rawList = Array.isArray(rawIds) ? rawIds : [rawIds];
  const ids: string[] = [];
  for (const item of rawList) {
    if (typeof item !== "string") continue;
    for (const part of item.split(",")) {
      const trimmed = part.trim();
      if (trimmed.length > 0) {
        ids.push(trimmed);
      }
    }
  }
  return ids;
}

export async function createApp(options: CreateAppOptions): Promise<AppInstance> {
  const store = new DataPackStore(options.dataDir);
  if (options.seedDemoIfEmpty && options.demoDataDir) {
    await store.seedDemoIfEmpty(options.demoDataDir);
  }

  const haClient = options.haClient ?? new HomeAssistantClient();
  const watcher = options.enableWatcher === false ? null : new DataPackWatcher(options.dataDir);
  const sseCleanups = new Set<() => void>();
  const directSseListeners = new Set<DataPackChangeListener>();

  const notifySseListeners = (changedPath: string) => {
    const event = {
      at: new Date().toISOString(),
      path: changedPath
    };
    for (const listener of directSseListeners) {
      listener(event);
    }
  };

  const app = express();
  app.disable("x-powered-by");

  // Register raw binary upload routes BEFORE global JSON/text parsers so binary payloads
  // are never intercepted or corrupted by Content-Type: text/plain or application/json.
  app.put(
    "/api/assets/*splat",
    express.raw({ type: () => true, limit: "25mb" }),
    async (req, res) => {
      const rawSplat = (req.params as { splat?: string | string[] }).splat;
      const filename = Array.isArray(rawSplat) ? rawSplat.join("/") : (rawSplat ?? "");
      const bodyBuffer = Buffer.isBuffer(req.body)
        ? req.body
        : typeof req.body === "string"
          ? Buffer.from(req.body, "utf8")
          : Buffer.alloc(0);

      const saved = await store.writeAsset(filename, bodyBuffer);
      notifySseListeners(saved.asset);
      res.status(200).json({ ok: true, asset: saved.asset, bytes: saved.bytes });
    }
  );

  app.post(
    "/api/datapack/import",
    express.raw({ type: () => true, limit: "50mb" }),
    async (req, res) => {
      const rawMode = req.query.mode;
      let mode: DataPackImportMode = "merge";
      if (rawMode !== undefined) {
        if (rawMode !== "merge" && rawMode !== "replace") {
          throw new ValidationError('Invalid import mode: expected "merge" or "replace"');
        }
        mode = rawMode;
      }

      const rawHeaderFilename = req.headers["x-filename"];
      let filename =
        typeof rawHeaderFilename === "string" && rawHeaderFilename.trim().length > 0
          ? rawHeaderFilename.trim()
          : "datapack";
      try {
        filename = decodeURIComponent(filename);
      } catch {
        // Keep raw header filename if it is not valid percent-encoding.
      }

      const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const result = await store.importDataPack(bodyBuffer, filename, mode, {
        haConnected: haClient.isConfigured()
      });

      notifySseListeners(result.filesImported[0] ?? "manifest.json");
      res.status(200).json({
        ok: true,
        mode: result.mode,
        filesImported: result.filesImported,
        bootstrap: result.bootstrap
      });
    }
  );

  app.use(express.json({ limit: "2mb" }));
  app.use(express.text({ type: ["text/plain", "text/markdown"], limit: "2mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      version: HOME_ATLAS_VERSION,
      haConnected: haClient.isConfigured()
    });
  });

  app.get("/api/bootstrap", async (_req, res) => {
    const payload = await store.bootstrap({ haConnected: haClient.isConfigured() });
    res.json(payload);
  });

  app.get("/api/assets/*splat", async (req, res, next) => {
    const rawSplat = (req.params as { splat?: string | string[] }).splat;
    const relPath = Array.isArray(rawSplat) ? rawSplat.join("/") : (rawSplat ?? "");

    const { root, relPath: safeRelPath, absPath } = await store.resolveAssetPathVerified(relPath);
    const stat = await fs.stat(absPath).catch(() => null);
    if (!stat || !stat.isFile()) {
      throw new NotFoundError(`Asset not found: ${relPath}`);
    }

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.sendFile(safeRelPath, { root, dotfiles: "deny" }, (err) => {
      if (err) next(err);
    });
  });

  app.get("/api/datapack/export", async (_req, res) => {
    const archiveBuffer = await store.exportDataPack();
    res.setHeader("Content-Type", "application/gzip");
    res.setHeader("Content-Disposition", 'attachment; filename="home-atlas-data.tar.gz"');
    res.status(200).send(archiveBuffer);
  });

  app.post("/api/entities/:collection", async (req, res) => {
    if (!isPlainObject(req.body)) {
      throw new ValidationError("Request body must be a JSON object");
    }
    const collection = req.params.collection;
    const entityInput = {
      ...req.body,
      collection: req.body.collection === undefined ? collection : req.body.collection
    } as unknown as Entity;
    const saved = await store.upsertEntity(collection, entityInput);
    res.status(201).json(saved);
  });

  app.put("/api/entities/:collection/:id", async (req, res) => {
    if (!isPlainObject(req.body)) {
      throw new ValidationError("Request body must be a JSON object");
    }
    const { collection, id } = req.params;
    if (req.body.id !== undefined && req.body.id !== id) {
      throw new ValidationError("Entity id in body must match URL parameter");
    }
    const entityInput = {
      ...req.body,
      id,
      collection: req.body.collection === undefined ? collection : req.body.collection
    } as unknown as Entity;
    const saved = await store.upsertEntity(collection, entityInput);
    res.status(200).json(saved);
  });

  app.delete("/api/entities/:collection/:id", async (req, res) => {
    const { collection, id } = req.params;
    await store.deleteEntity(collection, id);
    res.status(200).json({ ok: true, id, collection });
  });

  app.put("/api/layers/:id", async (req, res) => {
    if (!isPlainObject(req.body)) {
      throw new ValidationError("Request body must be a JSON object");
    }
    const anchor = ("anchor" in req.body ? req.body.anchor : req.body) as LayerAnchor;
    const updated = await store.updateLayerAnchor(req.params.id, anchor);
    res.status(200).json(updated);
  });

  app.get("/api/notes/:name", async (req, res) => {
    const name = req.params.name;
    const content = await store.readNote(name);
    res.status(200).json({ name, content });
  });

  app.put("/api/notes/:name", async (req, res) => {
    const name = req.params.name;
    let content: unknown;
    if (typeof req.body === "string") {
      content = req.body;
    } else if (isPlainObject(req.body) && typeof req.body.content === "string") {
      content = req.body.content;
    } else {
      throw new ValidationError("Note body must be text or JSON { content: string }");
    }
    await store.writeNote(name, content as string);
    res.status(200).json({ name, content });
  });

  app.get("/api/ha/states", async (req, res) => {
    const ids = parseEntityIdsQuery(req.query.ids);
    const invalid = ids.filter((id) => !isValidHaEntityId(id));
    if (invalid.length > 0) {
      throw new ValidationError(
        `Invalid Home Assistant entity ID(s): ${invalid.join(", ")}`,
        invalid.map((id) => `Invalid entityId: ${id}`)
      );
    }
    const response = await haClient.fetchStates(ids);
    res.status(200).json(response);
  });

  app.get("/api/events", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    res.write(": connected\n\n");

    const sendChange: DataPackChangeListener = (event) => {
      if (!res.writableEnded) {
        res.write(`event: change\ndata: ${JSON.stringify(event)}\n\n`);
      }
    };

    directSseListeners.add(sendChange);
    const unsubscribeWatcher = watcher ? watcher.subscribe(sendChange) : () => {};

    const keepaliveTimer = setInterval(() => {
      if (!res.writableEnded) {
        res.write(": keepalive\n\n");
      }
    }, 25_000);

    const cleanup = () => {
      clearInterval(keepaliveTimer);
      directSseListeners.delete(sendChange);
      unsubscribeWatcher();
      sseCleanups.delete(cleanup);
      if (!res.writableEnded) {
        res.end();
      }
    };

    sseCleanups.add(cleanup);
    req.on("close", cleanup);
  });

  // Never let unknown /api/* routes fall through to SPA index.html.
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found", code: "NOT_FOUND" });
  });

  if (options.webDistDir && fsSync.existsSync(options.webDistDir)) {
    const resolvedWebDist = path.resolve(options.webDistDir);
    const indexHtmlPath = path.join(resolvedWebDist, "index.html");
    app.use(express.static(resolvedWebDist));
    app.get("/{*splat}", (req, res, next) => {
      if (req.path === "/api" || req.path.startsWith("/api/")) {
        res.status(404).json({ error: "API endpoint not found", code: "NOT_FOUND" });
        return;
      }
      if (!fsSync.existsSync(indexHtmlPath)) {
        next();
        return;
      }
      res.sendFile("index.html", { root: resolvedWebDist }, (err) => {
        if (err) next(err);
      });
    });
  }

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof SafePathError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({
        error: err.message,
        code: err.code,
        details: err.errors
      });
      return;
    }
    if (err instanceof NotFoundError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: "Invalid JSON payload", code: "INVALID_JSON" });
      return;
    }
    if (err instanceof URIError) {
      res.status(400).json({ error: "Malformed URL encoding", code: "INVALID_URI" });
      return;
    }

    const clientStatus = getClientErrorStatus(err);
    if (clientStatus !== null) {
      const message = err instanceof Error && err.message ? err.message : "Request error";
      const code =
        (isPlainObject(err) || err instanceof Error) &&
        typeof (err as { type?: unknown }).type === "string"
          ? (err as { type: string }).type
          : err instanceof Error
            ? err.name
            : "CLIENT_ERROR";
      res.status(clientStatus).json({ error: message, code });
      return;
    }

    res.status(500).json({ error: "Internal server error", code: "INTERNAL_ERROR" });
  });

  const close = async (): Promise<void> => {
    for (const cleanup of Array.from(sseCleanups)) {
      cleanup();
    }
    directSseListeners.clear();
    watcher?.close();
  };

  return { app, store, close };
}
