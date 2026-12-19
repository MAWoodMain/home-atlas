import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
  type BootstrapPayload,
  type EntitiesFile,
  type Entity,
  type LayerAnchor,
  type LayerDefinition,
  type Manifest,
  validateEntitiesFile,
  validateLayer,
  validateManifest
} from "@home-atlas/shared";
import {
  assertSafeAssetFilename,
  commitStagedDataPack,
  type DataPackImportMode,
  exportDataPackTarGz,
  extractAndValidateArchive,
  writeBufferAtomic
} from "./dataPackArchive.js";
import { NotFoundError, SafePathError, ValidationError } from "./errors.js";

export { NotFoundError, SafePathError, ValidationError };

const SAFE_NOTE_NAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.md$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStrictlyContained(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return Boolean(
    relative && relative !== "." && !relative.startsWith("..") && !path.isAbsolute(relative)
  );
}

function resolveContainedPath(
  rootDir: string,
  relPath: string,
  statusOnEscape: 400 | 403 = 403
): string {
  if (!relPath || typeof relPath !== "string") {
    throw new SafePathError("Path must be a non-empty string", 400);
  }
  if (relPath.includes("\0") || relPath.includes("\\")) {
    throw new SafePathError("Path contains forbidden characters", 400);
  }
  if (path.isAbsolute(relPath) || /^[a-zA-Z]:/.test(relPath)) {
    throw new SafePathError("Absolute paths are not allowed", statusOnEscape);
  }
  const segments = relPath.split("/");
  if (segments.some((seg) => seg === ".." || seg === "")) {
    throw new SafePathError("Path traversal segments are not allowed", statusOnEscape);
  }

  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, relPath);
  if (!isStrictlyContained(resolvedRoot, resolvedTarget)) {
    throw new SafePathError("Resolved path escapes allowed directory", statusOnEscape);
  }
  return resolvedTarget;
}

async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  await writeBufferAtomic(filePath, Buffer.from(content, "utf8"));
}

export class DataPackStore {
  readonly dataDir: string;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
  }

  private withWriteLock<T>(task: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(task, task);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  resolveAssetPath(relPath: string): string {
    const assetsRoot = path.resolve(this.dataDir, "assets");
    return resolveContainedPath(assetsRoot, relPath, 403);
  }

  async resolveAssetPathVerified(
    relPath: string
  ): Promise<{ root: string; relPath: string; absPath: string }> {
    const candidate = this.resolveAssetPath(relPath);
    const assetsRoot = path.resolve(this.dataDir, "assets");

    let realDataDir: string;
    try {
      realDataDir = await fs.realpath(this.dataDir);
    } catch {
      throw new NotFoundError("Data directory not found");
    }

    let realAssetsRoot: string;
    try {
      realAssetsRoot = await fs.realpath(assetsRoot);
    } catch {
      throw new NotFoundError("Assets directory not found");
    }

    if (!isStrictlyContained(realDataDir, realAssetsRoot)) {
      throw new SafePathError("Resolved assets directory escapes data directory", 403);
    }

    let realCandidate: string;
    try {
      realCandidate = await fs.realpath(candidate);
    } catch {
      throw new NotFoundError(`Asset not found: ${relPath}`);
    }

    if (!isStrictlyContained(realAssetsRoot, realCandidate)) {
      throw new SafePathError("Resolved asset symlink escapes assets directory", 403);
    }

    return {
      root: realAssetsRoot,
      relPath: path.relative(realAssetsRoot, realCandidate).split(path.sep).join("/"),
      absPath: realCandidate
    };
  }

  private resolveNotePath(name: string): string {
    if (
      !name ||
      typeof name !== "string" ||
      name.includes("\0") ||
      name.includes("..") ||
      !SAFE_NOTE_NAME_REGEX.test(name)
    ) {
      throw new SafePathError(
        "Invalid note filename: must match ^[a-zA-Z0-9][a-zA-Z0-9._-]*\\.md$ without '..'",
        400
      );
    }
    const notesRoot = path.resolve(this.dataDir, "notes");
    return resolveContainedPath(notesRoot, name, 400);
  }

  async resolveNotePathVerified(
    name: string,
    options?: { allowMissing?: boolean }
  ): Promise<string> {
    const candidate = this.resolveNotePath(name);
    const notesRoot = path.resolve(this.dataDir, "notes");

    let realDataDir: string;
    try {
      realDataDir = await fs.realpath(this.dataDir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        if (options?.allowMissing) {
          return candidate;
        }
        throw new NotFoundError(`Note not found: ${name}`);
      }
      throw err;
    }

    let realNotesRoot: string;
    try {
      realNotesRoot = await fs.realpath(notesRoot);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        const lstat = await fs.lstat(notesRoot).catch(() => null);
        if (lstat?.isSymbolicLink()) {
          throw new SafePathError("Resolved notes directory symlink escapes data directory", 403);
        }
        if (options?.allowMissing) {
          return path.join(realDataDir, "notes", name);
        }
        throw new NotFoundError(`Note not found: ${name}`);
      }
      throw err;
    }

    if (!isStrictlyContained(realDataDir, realNotesRoot)) {
      throw new SafePathError("Resolved notes directory escapes data directory", 403);
    }

    const noteInRealRoot = path.join(realNotesRoot, name);
    let realNotePath: string;
    try {
      realNotePath = await fs.realpath(noteInRealRoot);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        const lstat = await fs.lstat(noteInRealRoot).catch(() => null);
        if (lstat?.isSymbolicLink()) {
          throw new SafePathError("Resolved note symlink escapes notes directory", 403);
        }
        if (options?.allowMissing) {
          return noteInRealRoot;
        }
        throw new NotFoundError(`Note not found: ${name}`);
      }
      throw err;
    }

    if (!isStrictlyContained(realNotesRoot, realNotePath)) {
      throw new SafePathError("Resolved note symlink escapes notes directory", 403);
    }

    return realNotePath;
  }

  async seedDemoIfEmpty(demoDir: string): Promise<boolean> {
    return this.withWriteLock(async () => {
      let entries: string[] = [];
      try {
        entries = await fs.readdir(this.dataDir);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== "ENOENT") {
          throw err;
        }
        await fs.mkdir(this.dataDir, { recursive: true });
      }

      if (entries.length > 0) {
        return false;
      }

      await fs.cp(path.resolve(demoDir), this.dataDir, { recursive: true });
      return true;
    });
  }

  private async readJsonFile(filePath: string): Promise<unknown> {
    let raw: string;
    try {
      raw = await fs.readFile(filePath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        throw new NotFoundError(`File not found: ${path.basename(filePath)}`);
      }
      throw err;
    }
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      throw new ValidationError(`Invalid JSON in ${path.basename(filePath)}`);
    }
  }

  private async loadManifest(): Promise<Manifest> {
    const manifestPath = path.join(this.dataDir, "manifest.json");
    const raw = await this.readJsonFile(manifestPath);
    const result = validateManifest(raw);
    if (!result.valid) {
      throw new ValidationError("Invalid manifest.json", result.errors);
    }
    return raw as Manifest;
  }

  async bootstrap(options?: { haConnected?: boolean }): Promise<BootstrapPayload> {
    const warnings: string[] = [];
    const manifest = await this.loadManifest();

    const layers: LayerDefinition[] = [];
    for (const layerRelPath of manifest.layers) {
      try {
        const absLayerPath = resolveContainedPath(this.dataDir, layerRelPath, 400);
        const rawLayer = await this.readJsonFile(absLayerPath);
        const validation = validateLayer(rawLayer);
        if (!validation.valid) {
          for (const err of validation.errors) {
            warnings.push(`Layer ${layerRelPath}: ${err}`);
          }
        }
        if (isPlainObject(rawLayer) && typeof rawLayer.id === "string") {
          layers.push(rawLayer as unknown as LayerDefinition);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`Layer ${layerRelPath}: ${msg}`);
      }
    }

    const entities: Record<string, Entity[]> = {};
    for (const col of manifest.collections) {
      try {
        const absEntityPath = resolveContainedPath(this.dataDir, col.file, 400);
        const rawFile = await this.readJsonFile(absEntityPath);
        const validation = validateEntitiesFile(rawFile);
        if (!validation.valid) {
          for (const err of validation.errors) {
            warnings.push(`Collection ${col.id} (${col.file}): ${err}`);
          }
        }
        if (isPlainObject(rawFile) && typeof rawFile.collection === "string") {
          if (rawFile.collection !== col.id) {
            warnings.push(
              `Collection ${col.id} (${col.file}): file collection "${rawFile.collection}" does not match manifest id "${col.id}"`
            );
          }
          entities[col.id] = Array.isArray(rawFile.entities)
            ? (rawFile.entities as Entity[])
            : [];
        } else {
          entities[col.id] = [];
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`Collection ${col.id} (${col.file}): ${msg}`);
        entities[col.id] = [];
      }
    }

    let writable = false;
    try {
      await fs.access(this.dataDir, fsConstants.W_OK);
      writable = true;
    } catch {
      writable = false;
    }

    return {
      manifest,
      layers,
      entities,
      capabilities: {
        writable,
        haConnected: options?.haConnected ?? false
      },
      warnings
    };
  }

  async upsertEntity(collectionId: string, entityInput: Entity): Promise<Entity> {
    return this.withWriteLock(async () => {
      if (!isPlainObject(entityInput)) {
        throw new ValidationError("Entity payload must be a JSON object");
      }

      const manifest = await this.loadManifest();
      const colDef = manifest.collections.find((c) => c.id === collectionId);
      if (!colDef) {
        throw new NotFoundError(`Unknown collection: ${collectionId}`);
      }

      const filePath = resolveContainedPath(this.dataDir, colDef.file, 400);
      const rawExisting = await this.readJsonFile(filePath);
      const existingCheck = validateEntitiesFile(rawExisting);
      if (!existingCheck.valid) {
        throw new ValidationError(
          `Existing collection file ${colDef.file} is invalid`,
          existingCheck.errors
        );
      }

      const existingFile = rawExisting as EntitiesFile;
      const nextEntity: Entity = {
        ...entityInput,
        updatedAt: new Date().toISOString()
      };

      const nextEntities = [...existingFile.entities];
      const existingIdx =
        typeof nextEntity.id === "string"
          ? nextEntities.findIndex((e) => e.id === nextEntity.id)
          : -1;
      if (existingIdx >= 0) {
        nextEntities[existingIdx] = nextEntity;
      } else {
        nextEntities.push(nextEntity);
      }

      const nextFile: EntitiesFile = {
        collection: existingFile.collection,
        entities: nextEntities
      };

      const validation = validateEntitiesFile(nextFile);
      if (!validation.valid) {
        throw new ValidationError("Entity validation failed", validation.errors);
      }

      await writeFileAtomic(filePath, `${JSON.stringify(nextFile, null, 2)}\n`);
      return nextEntity;
    });
  }

  async deleteEntity(collectionId: string, entityId: string): Promise<void> {
    return this.withWriteLock(async () => {
      const manifest = await this.loadManifest();
      const colDef = manifest.collections.find((c) => c.id === collectionId);
      if (!colDef) {
        throw new NotFoundError(`Unknown collection: ${collectionId}`);
      }

      const filePath = resolveContainedPath(this.dataDir, colDef.file, 400);
      const rawExisting = await this.readJsonFile(filePath);
      const existingCheck = validateEntitiesFile(rawExisting);
      if (!existingCheck.valid) {
        throw new ValidationError(
          `Existing collection file ${colDef.file} is invalid`,
          existingCheck.errors
        );
      }

      const existingFile = rawExisting as EntitiesFile;
      const idx = existingFile.entities.findIndex((e) => e.id === entityId);
      if (idx === -1) {
        throw new NotFoundError(`Entity "${entityId}" not found in collection "${collectionId}"`);
      }

      const nextFile: EntitiesFile = {
        collection: existingFile.collection,
        entities: existingFile.entities.filter((e) => e.id !== entityId)
      };

      const validation = validateEntitiesFile(nextFile);
      if (!validation.valid) {
        throw new ValidationError("Entities file validation failed", validation.errors);
      }

      await writeFileAtomic(filePath, `${JSON.stringify(nextFile, null, 2)}\n`);
    });
  }

  async updateLayerAnchor(layerId: string, anchor: LayerAnchor): Promise<LayerDefinition> {
    return this.withWriteLock(async () => {
      const manifest = await this.loadManifest();
      let targetPath: string | null = null;
      let existingLayer: LayerDefinition | null = null;

      for (const layerRelPath of manifest.layers) {
        const absPath = resolveContainedPath(this.dataDir, layerRelPath, 400);
        const rawLayer = await this.readJsonFile(absPath);
        if (isPlainObject(rawLayer) && rawLayer.id === layerId) {
          targetPath = absPath;
          existingLayer = rawLayer as unknown as LayerDefinition;
          break;
        }
      }

      if (!targetPath || !existingLayer) {
        throw new NotFoundError(`Layer "${layerId}" not found`);
      }

      const nextLayer: LayerDefinition = {
        ...existingLayer,
        anchor
      };

      const validation = validateLayer(nextLayer);
      if (!validation.valid) {
        throw new ValidationError("Layer validation failed", validation.errors);
      }

      await writeFileAtomic(targetPath, `${JSON.stringify(nextLayer, null, 2)}\n`);
      return nextLayer;
    });
  }

  async readNote(name: string): Promise<string> {
    const notePath = await this.resolveNotePathVerified(name);
    try {
      return await fs.readFile(notePath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        throw new NotFoundError(`Note not found: ${name}`);
      }
      throw err;
    }
  }

  async writeNote(name: string, content: string): Promise<void> {
    this.resolveNotePath(name);
    if (typeof content !== "string") {
      throw new ValidationError("Note content must be a string");
    }
    await this.withWriteLock(async () => {
      const notePath = await this.resolveNotePathVerified(name, { allowMissing: true });
      await writeFileAtomic(notePath, content);
    });
  }

  private async resolveWritableAssetPath(filename: string): Promise<string> {
    assertSafeAssetFilename(filename);
    const assetsRoot = path.resolve(this.dataDir, "assets");
    const candidate = resolveContainedPath(assetsRoot, filename, 400);

    let realDataDir: string;
    try {
      realDataDir = await fs.realpath(this.dataDir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return candidate;
      }
      throw err;
    }

    let realAssetsRoot: string;
    try {
      realAssetsRoot = await fs.realpath(assetsRoot);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        const lstat = await fs.lstat(assetsRoot).catch(() => null);
        if (lstat?.isSymbolicLink()) {
          throw new SafePathError("Resolved assets directory symlink escapes data directory", 403);
        }
        return path.join(realDataDir, "assets", filename);
      }
      throw err;
    }

    if (!isStrictlyContained(realDataDir, realAssetsRoot)) {
      throw new SafePathError("Resolved assets directory escapes data directory", 403);
    }

    const assetInRealRoot = path.join(realAssetsRoot, filename);
    const targetLstat = await fs.lstat(assetInRealRoot).catch(() => null);
    if (targetLstat?.isSymbolicLink()) {
      const realTarget = await fs.realpath(assetInRealRoot).catch(() => null);
      if (!realTarget || !isStrictlyContained(realAssetsRoot, realTarget)) {
        throw new SafePathError("Resolved asset symlink escapes assets directory", 403);
      }
      return realTarget;
    }

    return assetInRealRoot;
  }

  async writeAsset(
    filename: string,
    buffer: Buffer
  ): Promise<{ asset: string; bytes: number }> {
    assertSafeAssetFilename(filename);
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new ValidationError("Asset payload must not be empty");
    }

    return this.withWriteLock(async () => {
      const assetPath = await this.resolveWritableAssetPath(filename);
      await writeBufferAtomic(assetPath, buffer);
      return {
        asset: `assets/${filename}`,
        bytes: buffer.length
      };
    });
  }

  async importDataPack(
    buffer: Buffer,
    filename: string,
    mode: DataPackImportMode = "merge",
    options?: { haConnected?: boolean }
  ): Promise<{ mode: DataPackImportMode; filesImported: string[]; bootstrap: BootstrapPayload }> {
    return this.withWriteLock(async () => {
      const staged = await extractAndValidateArchive(buffer, filename, this.dataDir, mode);
      await commitStagedDataPack(staged.stagingDir, this.dataDir, mode, staged.importedFiles);
      const bootstrap = await this.bootstrap({ haConnected: options?.haConnected ?? false });
      return {
        mode,
        filesImported: staged.importedFiles,
        bootstrap
      };
    });
  }

  async exportDataPack(): Promise<Buffer> {
    return this.withWriteLock(async () => {
      return exportDataPackTarGz(this.dataDir);
    });
  }
}
