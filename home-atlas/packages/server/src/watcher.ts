import fs, { type FSWatcher } from "node:fs";
import path from "node:path";

export interface DataPackChangeEvent {
  at: string;
  path: string;
}

export type DataPackChangeListener = (event: DataPackChangeEvent) => void;

export interface DataPackWatcherOptions {
  debounceMs?: number;
}

function isIgnoredPath(relPath: string): boolean {
  if (!relPath) return false;
  const normalized = relPath.replace(/\\/g, "/");
  const segments = normalized.split("/");
  return (
    normalized.endsWith(".tmp") ||
    segments.some((seg) => seg.endsWith(".tmp") || seg === ".git")
  );
}

export class DataPackWatcher {
  private readonly listeners = new Set<DataPackChangeListener>();
  private readonly debounceMs: number;
  private watcher: FSWatcher | null = null;
  private debounceTimer: NodeJS.Timeout | null = null;
  private pendingPath = "";
  private closed = false;

  constructor(dataDir: string, options: DataPackWatcherOptions = {}) {
    this.debounceMs = options.debounceMs ?? 120;
    const resolvedDir = path.resolve(dataDir);

    if (fs.existsSync(resolvedDir)) {
      this.watcher = fs.watch(resolvedDir, { recursive: true }, (_eventType, filename) => {
        if (this.closed) return;
        const relPath = typeof filename === "string" ? filename.replace(/\\/g, "/") : "";
        if (isIgnoredPath(relPath)) return;

        this.pendingPath = relPath;
        if (this.debounceTimer) {
          clearTimeout(this.debounceTimer);
        }
        this.debounceTimer = setTimeout(() => {
          this.debounceTimer = null;
          if (this.closed) return;
          const event: DataPackChangeEvent = {
            at: new Date().toISOString(),
            path: this.pendingPath
          };
          for (const listener of this.listeners) {
            listener(event);
          }
        }, this.debounceMs);
      });

      this.watcher.on("error", () => {
        // Ignore transient watch errors so background watching never crashes the server.
      });
    }
  }

  subscribe(listener: DataPackChangeListener): () => void {
    if (this.closed) {
      return () => {};
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.listeners.clear();
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
  }
}
