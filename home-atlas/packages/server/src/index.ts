import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { HOME_ATLAS_VERSION } from "@home-atlas/shared";
import { createApp, type AppInstance, type CreateAppOptions } from "./app.js";
import {
  type DataPackImportMode,
  type StagedDataPack,
  type StagedValidationResult,
  validateStagedDataPack
} from "./dataPackArchive.js";
import { HomeAssistantClient } from "./haClient.js";
import { DataPackStore, NotFoundError, SafePathError, ValidationError } from "./store.js";
import { DataPackWatcher } from "./watcher.js";

export {
  createApp,
  DataPackStore,
  DataPackWatcher,
  HomeAssistantClient,
  NotFoundError,
  SafePathError,
  validateStagedDataPack,
  ValidationError,
  type AppInstance,
  type CreateAppOptions,
  type DataPackImportMode,
  type StagedDataPack,
  type StagedValidationResult
};

export function getServerVersion(): string {
  return HOME_ATLAS_VERSION;
}

export async function startServer(): Promise<void> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const defaultDemoDir = path.resolve(__dirname, "../../../demo-data");
  const defaultWebDistDir = path.resolve(__dirname, "../../web/dist");

  const port = Number.parseInt(process.env.PORT ?? "8099", 10) || 8099;
  const dataDir = process.env.DATA_DIR ?? defaultDemoDir;
  const demoDataDir = process.env.DEMO_DATA_DIR ?? defaultDemoDir;
  const webDistDir = process.env.WEB_DIST_DIR ?? defaultWebDistDir;
  const seedDemoIfEmpty = (process.env.SEED_DEMO_IF_EMPTY ?? "true").toLowerCase() === "true";

  const instance = await createApp({
    dataDir,
    demoDataDir,
    webDistDir,
    seedDemoIfEmpty
  });

  const server = instance.app.listen(port, () => {
    console.log(
      `Home Atlas server v${HOME_ATLAS_VERSION} listening on port ${port} (DATA_DIR=${path.resolve(dataDir)})`
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down Home Atlas server...`);
    await instance.close();
    server.close(() => {
      process.exit(0);
    });
    server.closeIdleConnections?.();
  };

  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void startServer().catch((err) => {
    console.error("Failed to start Home Atlas server:", err);
    process.exit(1);
  });
}
