import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import zlib from "node:zlib";
import { Unzip, UnzipInflate, UnzipPassThrough, unzipSync } from "fflate";
import tarStream from "tar-stream";
import {
  type EntitiesFile,
  type LayerDefinition,
  type Manifest,
  validateEntitiesFile,
  validateLayer,
  validateManifest
} from "@home-atlas/shared";
import { SafePathError, ValidationError } from "./errors.js";

export const MAX_COMPRESSED_ARCHIVE_BYTES = 50 * 1024 * 1024;
export const MAX_EXTRACTED_ARCHIVE_BYTES = 150 * 1024 * 1024;
export const MAX_ARCHIVE_ENTRIES = 1000;

export const SAFE_ASSET_NAME_REGEX =
  /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(svg|png|jpg|jpeg|webp)$/;
const SAFE_JSON_NAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.json$/;
const SAFE_MD_NAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.md$/;
const PACK_DIRECTORIES = new Set(["assets", "layers", "entities", "notes"]);

export type DataPackImportMode = "merge" | "replace";

export interface ExtractedEntry {
  relPath: string;
  data: Buffer;
}

export interface StagedDataPack {
  stagingDir: string;
  importedFiles: string[];
}

export interface StagedValidationResult {
  valid: boolean;
  errors: string[];
}

export function assertSafeAssetFilename(filename: string): void {
  if (
    !filename ||
    typeof filename !== "string" ||
    filename.includes("\0") ||
    filename.includes("..") ||
    filename.includes("/") ||
    filename.includes("\\") ||
    !SAFE_ASSET_NAME_REGEX.test(filename)
  ) {
    throw new SafePathError(
      "Invalid asset filename: must match ^[a-zA-Z0-9][a-zA-Z0-9._-]*\\.(svg|png|jpg|jpeg|webp)$ without '..'",
      400
    );
  }
}

export async function writeBufferAtomic(filePath: string, content: Buffer | string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  try {
    await fs.writeFile(tmpPath, content);
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

function isStrictlyContained(rootDir: string, targetPath: string): boolean {
  const rel = path.relative(rootDir, targetPath);
  return Boolean(rel && relativeIsSubpath(rel));
}

function relativeIsSubpath(rel: string): boolean {
  return rel !== "." && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function validateRawEntryPath(rawName: string, isDirectory: true): string | null;
function validateRawEntryPath(rawName: string, isDirectory: false): string;
function validateRawEntryPath(rawName: string, isDirectory: boolean): string | null {
  if (!rawName || typeof rawName !== "string") {
    throw new SafePathError("Archive entry has an empty path", 400);
  }
  if (rawName.includes("\0") || rawName.includes("\\")) {
    throw new SafePathError(`Archive entry contains forbidden characters: ${rawName}`, 400);
  }
  if (rawName.startsWith("/") || /^[a-zA-Z]:/.test(rawName)) {
    throw new SafePathError(`Absolute archive entry path is not allowed: ${rawName}`, 400);
  }
  if (rawName.includes("..")) {
    throw new SafePathError(`Path traversal is not allowed in archive entry: ${rawName}`, 400);
  }

  // Allow standard `tar -C dir .` leading `./` prefixes while still rejecting dotfiles like `./.env`.
  const withoutLeadingDotSlash = rawName.replace(/^(\.\/)+/, "");
  const trimmed = isDirectory
    ? withoutLeadingDotSlash.replace(/\/+$/, "")
    : withoutLeadingDotSlash;

  if (isDirectory && (trimmed === "" || trimmed === ".")) {
    return null;
  }

  if (!trimmed || trimmed === "." || (!isDirectory && rawName.endsWith("/"))) {
    throw new SafePathError(`Invalid archive entry path: ${rawName}`, 400);
  }

  const segments = trimmed.split("/");
  for (const seg of segments) {
    if (!seg || seg === ".." || seg.startsWith(".")) {
      throw new SafePathError(`Forbidden path segment in archive entry: ${rawName}`, 400);
    }
  }

  return trimmed;
}

export function isAllowlistedPackRelPath(relPath: string): boolean {
  if (!relPath || relPath.includes("\0") || relPath.includes("\\") || relPath.includes("..")) {
    return false;
  }
  if (relPath === "manifest.json" || relPath === "AGENTS.md") {
    return true;
  }
  const parts = relPath.split("/");
  if (parts.length !== 2) {
    return false;
  }
  const [dir, name] = parts;
  if (!name || name.startsWith(".")) {
    return false;
  }
  switch (dir) {
    case "assets":
      return SAFE_ASSET_NAME_REGEX.test(name);
    case "layers":
      return SAFE_JSON_NAME_REGEX.test(name);
    case "entities":
      return SAFE_JSON_NAME_REGEX.test(name);
    case "notes":
      return SAFE_MD_NAME_REGEX.test(name);
    default:
      return false;
  }
}

function resolveContainedForValidation(
  rootDir: string,
  relPath: string,
  label: string,
  errors: string[]
): string | null {
  if (!relPath || typeof relPath !== "string") {
    errors.push(`${label}: path must be a non-empty string`);
    return null;
  }
  if (relPath.includes("\0") || relPath.includes("\\")) {
    errors.push(`${label}: path "${relPath}" contains forbidden characters`);
    return null;
  }
  if (path.isAbsolute(relPath) || /^[a-zA-Z]:/.test(relPath)) {
    errors.push(`${label}: path "${relPath}" must be relative to dataDir`);
    return null;
  }
  const segments = relPath.split("/");
  if (segments.some((seg) => seg === ".." || seg === "")) {
    errors.push(`${label}: path "${relPath}" contains invalid traversal or empty segments`);
    return null;
  }

  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, relPath);
  if (!isStrictlyContained(resolvedRoot, resolvedTarget)) {
    errors.push(`${label}: path "${relPath}" escapes dataDir`);
    return null;
  }
  return resolvedTarget;
}

async function readJsonForValidation(
  rootDir: string,
  absPath: string,
  label: string,
  errors: string[]
): Promise<unknown | null> {
  let stat;
  try {
    stat = await fs.lstat(absPath);
  } catch {
    errors.push(`${label}: file does not exist (${path.relative(rootDir, absPath)})`);
    return null;
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    errors.push(`${label}: expected a regular file (${path.relative(rootDir, absPath)})`);
    return null;
  }
  try {
    const realRoot = await fs.realpath(rootDir);
    const realTarget = await fs.realpath(absPath);
    if (!isStrictlyContained(realRoot, realTarget)) {
      errors.push(`${label}: symlink escapes dataDir`);
      return null;
    }
    const raw = await fs.readFile(realTarget, "utf8");
    return JSON.parse(raw) as unknown;
  } catch (err) {
    errors.push(`${label}: invalid JSON (${err instanceof Error ? err.message : String(err)})`);
    return null;
  }
}

async function assertRegularFileExists(
  rootDir: string,
  absPath: string,
  label: string,
  errors: string[]
): Promise<boolean> {
  let stat;
  try {
    stat = await fs.lstat(absPath);
  } catch {
    errors.push(`${label}: referenced file not found (${path.relative(rootDir, absPath)})`);
    return false;
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    errors.push(`${label}: referenced path is not a regular file (${path.relative(rootDir, absPath)})`);
    return false;
  }
  const realRoot = await fs.realpath(rootDir);
  const realTarget = await fs.realpath(absPath);
  if (!isStrictlyContained(realRoot, realTarget)) {
    errors.push(`${label}: symlink escapes dataDir`);
    return false;
  }
  return true;
}

/**
 * Validates a staged Home Atlas data pack directory against all JSON schemas
 * and referential integrity rules.
 */
export async function validateStagedDataPack(dir: string): Promise<StagedValidationResult> {
  const errors: string[] = [];
  const resolvedDir = path.resolve(dir);

  let dirStat;
  try {
    dirStat = await fs.stat(resolvedDir);
  } catch {
    return {
      valid: false,
      errors: [`dataDir does not exist or is not a directory: ${resolvedDir}`]
    };
  }
  if (!dirStat.isDirectory()) {
    return {
      valid: false,
      errors: [`dataDir does not exist or is not a directory: ${resolvedDir}`]
    };
  }

  const manifestPath = path.join(resolvedDir, "manifest.json");
  const rawManifest = await readJsonForValidation(resolvedDir, manifestPath, "manifest.json", errors);
  if (!rawManifest) {
    return { valid: false, errors };
  }

  const manifestCheck = validateManifest(rawManifest);
  if (!manifestCheck.valid) {
    for (const msg of manifestCheck.errors) {
      errors.push(`manifest.json: ${msg}`);
    }
    return { valid: false, errors };
  }

  const manifest = rawManifest as Manifest;
  const loadedLayers = new Map<string, { layer: LayerDefinition; layerRel: string }>();

  for (const layerRel of manifest.layers) {
    const layerPath = resolveContainedForValidation(
      resolvedDir,
      layerRel,
      `manifest.layers[${layerRel}]`,
      errors
    );
    if (!layerPath) continue;

    const rawLayer = await readJsonForValidation(resolvedDir, layerPath, layerRel, errors);
    if (!rawLayer) continue;

    const layerCheck = validateLayer(rawLayer);
    if (!layerCheck.valid) {
      for (const msg of layerCheck.errors) {
        errors.push(`${layerRel}: ${msg}`);
      }
      continue;
    }

    const layer = rawLayer as LayerDefinition;
    if (loadedLayers.has(layer.id)) {
      errors.push(`${layerRel}: duplicate layer id "${layer.id}"`);
      continue;
    }
    loadedLayers.set(layer.id, { layer, layerRel });

    if (layer.asset) {
      const assetPath = resolveContainedForValidation(
        resolvedDir,
        layer.asset,
        `${layerRel}.asset`,
        errors
      );
      if (assetPath) {
        await assertRegularFileExists(
          resolvedDir,
          assetPath,
          `${layerRel}.asset (${layer.asset})`,
          errors
        );
      }
    }

    if (Array.isArray(layer.variants)) {
      const variantIds = new Set<string>();
      for (const variant of layer.variants) {
        if (variantIds.has(variant.id)) {
          errors.push(`${layerRel}: duplicate variant id "${variant.id}"`);
        }
        variantIds.add(variant.id);

        const variantAssetPath = resolveContainedForValidation(
          resolvedDir,
          variant.asset,
          `${layerRel}.variants[${variant.id}].asset`,
          errors
        );
        if (variantAssetPath) {
          await assertRegularFileExists(
            resolvedDir,
            variantAssetPath,
            `${layerRel}.variants[${variant.id}].asset (${variant.asset})`,
            errors
          );
        }
      }
      if (layer.defaultVariantId && !variantIds.has(layer.defaultVariantId)) {
        errors.push(
          `${layerRel}: defaultVariantId "${layer.defaultVariantId}" does not match any variant`
        );
      }
    }
  }

  if (!loadedLayers.has(manifest.defaultLayerId)) {
    errors.push(`manifest.json: defaultLayerId "${manifest.defaultLayerId}" not found in layers`);
  }

  for (const { layer, layerRel } of loadedLayers.values()) {
    if (layer.kind === "child" && layer.parentLayerId && !loadedLayers.has(layer.parentLayerId)) {
      errors.push(
        `${layerRel}: child layer parentLayerId "${layer.parentLayerId}" does not exist`
      );
    }
  }

  const seenCollections = new Set<string>();
  const allEntityIds = new Map<string, string>();

  for (const col of manifest.collections) {
    if (seenCollections.has(col.id)) {
      errors.push(`manifest.json: duplicate collection id "${col.id}"`);
    }
    seenCollections.add(col.id);

    const colPath = resolveContainedForValidation(
      resolvedDir,
      col.file,
      `manifest.collections[${col.id}].file`,
      errors
    );
    if (!colPath) continue;

    const rawEntitiesFile = await readJsonForValidation(resolvedDir, colPath, col.file, errors);
    if (!rawEntitiesFile) continue;

    const entitiesCheck = validateEntitiesFile(rawEntitiesFile);
    if (!entitiesCheck.valid) {
      for (const msg of entitiesCheck.errors) {
        errors.push(`${col.file}: ${msg}`);
      }
      continue;
    }

    const entitiesFile = rawEntitiesFile as EntitiesFile;
    if (entitiesFile.collection !== col.id) {
      errors.push(
        `${col.file}: collection "${entitiesFile.collection}" does not match manifest collection "${col.id}"`
      );
    }

    const collectionEntityIds = new Set<string>();
    for (const entity of entitiesFile.entities) {
      if (collectionEntityIds.has(entity.id)) {
        errors.push(`${col.file}: duplicate entity id "${entity.id}" in collection "${col.id}"`);
      } else if (allEntityIds.has(entity.id)) {
        errors.push(
          `${col.file}: duplicate entity id "${entity.id}" (already defined in collection "${allEntityIds.get(entity.id)}")`
        );
      } else {
        allEntityIds.set(entity.id, col.id);
      }
      collectionEntityIds.add(entity.id);

      if (!loadedLayers.has(entity.layerId)) {
        errors.push(
          `${col.file}: entity "${entity.id}" references unknown layerId "${entity.layerId}"`
        );
      }

      if (entity.noteFile) {
        const notePath = resolveContainedForValidation(
          resolvedDir,
          entity.noteFile,
          `${col.file} (${entity.id}).noteFile`,
          errors
        );
        if (notePath) {
          await assertRegularFileExists(
            resolvedDir,
            notePath,
            `${col.file} (${entity.id}).noteFile (${entity.noteFile})`,
            errors
          );
        }
      }
    }
  }

  if (!allEntityIds.has(manifest.homeEntityId)) {
    errors.push(`manifest.json: homeEntityId "${manifest.homeEntityId}" not found in any collection`);
  }

  for (const { layer, layerRel } of loadedLayers.values()) {
    if (layer.parentEntityId && !allEntityIds.has(layer.parentEntityId)) {
      errors.push(
        `${layerRel}: parentEntityId "${layer.parentEntityId}" not found in any collection`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

function detectArchiveKind(buffer: Buffer, filename: string): "targz" | "zip" {
  if (buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b) {
    return "targz";
  }
  if (buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
    return "zip";
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) {
    return "targz";
  }
  if (lower.endsWith(".zip")) {
    return "zip";
  }
  throw new ValidationError("Unsupported archive format: expected .tar.gz, .tgz, or .zip");
}

async function extractTarGzEntries(
  buffer: Buffer
): Promise<{ files: ExtractedEntry[]; dirs: string[] }> {
  const files: ExtractedEntry[] = [];
  const dirs: string[] = [];

  return new Promise((resolve, reject) => {
    let settled = false;
    let totalGunzipBytes = 0;
    let totalFileBytes = 0;
    let entryCount = 0;

    const gunzip = zlib.createGunzip({ maxOutputLength: MAX_EXTRACTED_ARCHIVE_BYTES });
    const extract = tarStream.extract();
    const source = Readable.from(buffer);

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      source.destroy();
      gunzip.destroy();
      extract.destroy();
      reject(err);
    };

    gunzip.on("data", (chunk: Buffer) => {
      totalGunzipBytes += chunk.length;
      if (totalGunzipBytes > MAX_EXTRACTED_ARCHIVE_BYTES) {
        fail(
          new ValidationError(
            `Archive exceeds maximum extracted size limit (${MAX_EXTRACTED_ARCHIVE_BYTES} bytes)`
          )
        );
      }
    });

    gunzip.on("error", (err) => {
      fail(new ValidationError(`Invalid gzip archive: ${err.message}`));
    });

    extract.on("error", (err) => {
      fail(new ValidationError(`Invalid tar archive: ${err.message}`));
    });

    extract.on("entry", (header, stream, next) => {
      if (settled) {
        stream.resume();
        next();
        return;
      }

      entryCount += 1;
      if (entryCount > MAX_ARCHIVE_ENTRIES) {
        stream.resume();
        const err = new ValidationError(
          `Archive exceeds maximum entry count (${MAX_ARCHIVE_ENTRIES})`
        );
        fail(err);
        next(err);
        return;
      }

      const type = header.type ?? "file";
      if (type !== "file" && type !== "directory") {
        stream.resume();
        const err = new SafePathError(
          `Archive contains forbidden non-regular entry "${header.name}" (type: ${type})`,
          400
        );
        fail(err);
        next(err);
        return;
      }

      if (type === "directory") {
        let cleanDir: string | null;
        try {
          cleanDir = validateRawEntryPath(header.name, true);
        } catch (err) {
          stream.resume();
          const error = err instanceof Error ? err : new SafePathError(String(err), 400);
          fail(error);
          next(error);
          return;
        }
        if (cleanDir !== null) {
          dirs.push(cleanDir);
        }
        stream.resume();
        next();
        return;
      }

      let cleanPath: string;
      try {
        cleanPath = validateRawEntryPath(header.name, false);
      } catch (err) {
        stream.resume();
        const error = err instanceof Error ? err : new SafePathError(String(err), 400);
        fail(error);
        next(error);
        return;
      }

      const chunks: Buffer[] = [];
      stream.on("data", (rawChunk: unknown) => {
        if (settled) return;
        const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk as Uint8Array);
        totalFileBytes += chunk.length;
        if (totalFileBytes > MAX_EXTRACTED_ARCHIVE_BYTES) {
          const err = new ValidationError(
            `Archive exceeds maximum extracted size limit (${MAX_EXTRACTED_ARCHIVE_BYTES} bytes)`
          );
          fail(err);
          stream.destroy();
          next(err);
          return;
        }
        chunks.push(chunk);
      });

      stream.on("end", () => {
        if (settled) return;
        files.push({
          relPath: cleanPath,
          data: Buffer.concat(chunks)
        });
        next();
      });

      stream.on("error", (err) => {
        fail(new ValidationError(`Failed reading tar entry "${header.name}": ${err.message}`));
        next(err);
      });
    });

    extract.on("finish", () => {
      if (settled) return;
      settled = true;
      resolve({ files, dirs });
    });

    source.pipe(gunzip).pipe(extract);
  });
}

const ZIP_STREAM_CHUNK_BYTES = 16 * 1024;

function extractZipEntries(buffer: Buffer): { files: ExtractedEntry[]; dirs: string[] } {
  const dirs: string[] = [];
  const files: ExtractedEntry[] = [];
  const cdDirs = new Set<string>();
  const u8 = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);

  // 1. Central-directory metadata pre-check (filter returns false so nothing is decompressed here).
  let cdEntryCount = 0;
  let claimedBytes = 0;
  try {
    unzipSync(u8, {
      filter(file) {
        cdEntryCount += 1;
        if (cdEntryCount > MAX_ARCHIVE_ENTRIES) {
          throw new ValidationError(
            `Archive exceeds maximum entry count (${MAX_ARCHIVE_ENTRIES})`
          );
        }

        const unixType = (file.attrs >>> 16) & 0o170000;
        const isDir = file.name.endsWith("/") || unixType === 0o040000;
        if (unixType !== 0 && unixType !== 0o100000 && unixType !== 0o040000) {
          throw new SafePathError(
            `Archive contains forbidden non-regular entry "${file.name}"`,
            400
          );
        }

        validateRawEntryPath(file.name, isDir as true);
        if (isDir) {
          cdDirs.add(file.name);
          return false;
        }

        if (file.compression === 0 && file.size !== file.originalSize) {
          throw new ValidationError(
            `Invalid zip archive: stored entry "${file.name}" size mismatch (${file.size} vs ${file.originalSize})`
          );
        }

        claimedBytes += Math.max(file.size, file.originalSize);
        if (claimedBytes > MAX_EXTRACTED_ARCHIVE_BYTES) {
          throw new ValidationError(
            `Archive exceeds maximum extracted size limit (${MAX_EXTRACTED_ARCHIVE_BYTES} bytes)`
          );
        }
        return false;
      }
    });
  } catch (err) {
    if (err instanceof SafePathError || err instanceof ValidationError) {
      throw err;
    }
    throw new ValidationError(
      `Invalid zip archive: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  // 2. Streaming decompression with incremental actual-byte counting.
  let streamEntryCount = 0;
  let totalActualBytes = 0;
  let pendingFiles = 0;
  let streamError: Error | null = null;

  const unzipper = new Unzip((file) => {
    if (streamError) return;

    streamEntryCount += 1;
    if (streamEntryCount > MAX_ARCHIVE_ENTRIES) {
      streamError = new ValidationError(
        `Archive exceeds maximum entry count (${MAX_ARCHIVE_ENTRIES})`
      );
      return;
    }

    const isDir = file.name.endsWith("/") || cdDirs.has(file.name);
    if (isDir) {
      try {
        const cleanDir = validateRawEntryPath(file.name, true);
        if (cleanDir !== null) {
          dirs.push(cleanDir);
        }
      } catch (err) {
        streamError = err instanceof Error ? err : new SafePathError(String(err), 400);
      }
      return;
    }

    let cleanPath: string;
    try {
      cleanPath = validateRawEntryPath(file.name, false);
    } catch (err) {
      streamError = err instanceof Error ? err : new SafePathError(String(err), 400);
      return;
    }

    if (file.compression !== 0 && file.compression !== 8) {
      streamError = new ValidationError(
        `Unsupported zip compression method (${file.compression}) for "${file.name}"`
      );
      return;
    }

    if (
      file.compression === 0 &&
      file.size !== undefined &&
      file.originalSize !== undefined &&
      file.size !== file.originalSize
    ) {
      streamError = new ValidationError(
        `Invalid zip archive: stored entry "${file.name}" size mismatch (${file.size} vs ${file.originalSize})`
      );
      return;
    }

    if (file.originalSize !== undefined && file.originalSize > MAX_EXTRACTED_ARCHIVE_BYTES) {
      streamError = new ValidationError(
        `Archive exceeds maximum extracted size limit (${MAX_EXTRACTED_ARCHIVE_BYTES} bytes)`
      );
      return;
    }

    const entryChunks: Buffer[] = [];
    let entryBytes = 0;
    pendingFiles += 1;

    file.ondata = (err, chunk, final) => {
      if (streamError) return;
      if (err) {
        streamError = new ValidationError(`Invalid zip archive: ${err.message}`);
        file.terminate();
        return;
      }

      if (chunk && chunk.byteLength > 0) {
        totalActualBytes += chunk.byteLength;
        entryBytes += chunk.byteLength;
        if (totalActualBytes > MAX_EXTRACTED_ARCHIVE_BYTES) {
          streamError = new ValidationError(
            `Archive exceeds maximum extracted size limit (${MAX_EXTRACTED_ARCHIVE_BYTES} bytes)`
          );
          file.terminate();
          return;
        }
        entryChunks.push(Buffer.from(chunk));
      }

      if (final) {
        pendingFiles -= 1;
        if (file.originalSize !== undefined && entryBytes !== file.originalSize) {
          streamError = new ValidationError(
            `Invalid zip archive: entry "${file.name}" extracted size (${entryBytes}) does not match declared size (${file.originalSize})`
          );
          return;
        }
        files.push({
          relPath: cleanPath,
          data: entryChunks.length === 1 ? entryChunks[0] : Buffer.concat(entryChunks)
        });
      }
    };

    try {
      file.start();
    } catch (err) {
      streamError =
        err instanceof SafePathError || err instanceof ValidationError
          ? err
          : new ValidationError(
              `Invalid zip archive: ${err instanceof Error ? err.message : String(err)}`
            );
    }
  });

  unzipper.register(UnzipPassThrough);
  unzipper.register(UnzipInflate);

  try {
    for (let offset = 0; offset < u8.length; offset += ZIP_STREAM_CHUNK_BYTES) {
      if (streamError) {
        throw streamError;
      }
      const end = Math.min(offset + ZIP_STREAM_CHUNK_BYTES, u8.length);
      unzipper.push(u8.subarray(offset, end), end === u8.length);
    }
    if (streamError) {
      throw streamError;
    }
    if (pendingFiles !== 0) {
      throw new ValidationError("Invalid zip archive: truncated entry stream");
    }
  } catch (err) {
    if (err instanceof SafePathError || err instanceof ValidationError) {
      throw err;
    }
    throw new ValidationError(
      `Invalid zip archive: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  return { files, dirs };
}

function normalizeAndAllowlistEntries(raw: {
  files: ExtractedEntry[];
  dirs: string[];
}): ExtractedEntry[] {
  if (raw.files.length === 0) {
    throw new ValidationError("Archive contains no files");
  }

  const firstSegments = new Set<string>();
  let allNested = true;
  for (const file of raw.files) {
    const parts = file.relPath.split("/");
    if (parts.length < 2) {
      allNested = false;
      break;
    }
    firstSegments.add(parts[0]);
  }

  let wrapperToStrip: string | null = null;
  if (allNested && firstSegments.size === 1) {
    const candidate = Array.from(firstSegments)[0];
    if (!PACK_DIRECTORIES.has(candidate)) {
      wrapperToStrip = candidate;
    }
  }

  const stripPrefix = (p: string): string => {
    if (!wrapperToStrip) return p;
    if (p === wrapperToStrip) return "";
    if (p.startsWith(`${wrapperToStrip}/`)) {
      return p.slice(wrapperToStrip.length + 1);
    }
    throw new SafePathError(`Disallowed archive entry outside pack wrapper: ${p}`, 400);
  };

  for (const dir of raw.dirs) {
    const stripped = stripPrefix(dir);
    if (stripped === "") continue;
    if (!PACK_DIRECTORIES.has(stripped)) {
      throw new SafePathError(`Disallowed directory in archive: ${dir}`, 400);
    }
  }

  const result: ExtractedEntry[] = [];
  for (const file of raw.files) {
    const normalized = stripPrefix(file.relPath);
    if (!isAllowlistedPackRelPath(normalized)) {
      throw new SafePathError(`Disallowed archive entry path: ${file.relPath}`, 400);
    }
    result.push({
      relPath: normalized,
      data: file.data
    });
  }

  return result;
}

async function listAllowlistedFiles(rootDir: string): Promise<string[]> {
  const results: string[] = [];

  for (const topFile of ["manifest.json", "AGENTS.md"]) {
    const abs = path.join(rootDir, topFile);
    const stat = await fs.lstat(abs).catch(() => null);
    if (stat && !stat.isSymbolicLink() && stat.isFile()) {
      results.push(topFile);
    }
  }

  for (const dirName of PACK_DIRECTORIES) {
    const dirPath = path.join(rootDir, dirName);
    const dirStat = await fs.lstat(dirPath).catch(() => null);
    if (!dirStat || dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
      continue;
    }
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const rel = `${dirName}/${entry.name}`;
      if (isAllowlistedPackRelPath(rel)) {
        results.push(rel);
      }
    }
  }

  return results.sort();
}

export async function extractAndValidateArchive(
  buffer: Buffer,
  filename: string,
  existingDataDir: string,
  mode: DataPackImportMode
): Promise<StagedDataPack> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ValidationError("Archive payload must not be empty");
  }
  if (buffer.length > MAX_COMPRESSED_ARCHIVE_BYTES) {
    throw new ValidationError(
      `Compressed archive exceeds maximum allowed size (${MAX_COMPRESSED_ARCHIVE_BYTES} bytes)`
    );
  }

  const kind = detectArchiveKind(buffer, filename);
  const rawExtracted =
    kind === "targz" ? await extractTarGzEntries(buffer) : extractZipEntries(buffer);
  const normalizedEntries = normalizeAndAllowlistEntries(rawExtracted);

  const stagingDir = await fs.mkdtemp(path.join(os.tmpdir(), "home-atlas-stage-"));
  try {
    if (mode === "merge") {
      const existingFiles = await listAllowlistedFiles(existingDataDir);
      for (const relPath of existingFiles) {
        const src = path.join(existingDataDir, relPath);
        const dest = path.join(stagingDir, relPath);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.copyFile(src, dest);
      }
    }

    const importedSet = new Set<string>();
    for (const entry of normalizedEntries) {
      const dest = path.join(stagingDir, entry.relPath);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, entry.data);
      importedSet.add(entry.relPath);
    }

    const validation = await validateStagedDataPack(stagingDir);
    if (!validation.valid) {
      throw new ValidationError(
        `Invalid data pack: ${validation.errors[0] ?? "validation failed"}`,
        validation.errors
      );
    }

    return {
      stagingDir,
      importedFiles: Array.from(importedSet).sort()
    };
  } catch (err) {
    await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

export async function commitStagedDataPack(
  stagingDir: string,
  dataDir: string,
  mode: DataPackImportMode,
  _importedFiles: string[]
): Promise<void> {
  try {
    await fs.mkdir(dataDir, { recursive: true });
    const realDataDir = await fs.realpath(dataDir);
    const stagedFiles = await listAllowlistedFiles(stagingDir);
    const stagedSet = new Set(stagedFiles);

    // Pre-verify target subdirectories are not symlinks and remain strictly inside realDataDir.
    const checkedParentDirs = new Set<string>();
    for (const relPath of stagedFiles) {
      const parentRel = path.dirname(relPath);
      if (parentRel === "." || checkedParentDirs.has(parentRel)) {
        continue;
      }
      checkedParentDirs.add(parentRel);

      const parentDir = path.join(realDataDir, parentRel);
      let lstat = null;
      try {
        lstat = await fs.lstat(parentDir);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
          throw err;
        }
      }
      if (lstat !== null) {
        if (lstat.isSymbolicLink()) {
          throw new SafePathError(
            `Refusing to write into symlinked pack directory: ${parentRel}`,
            403
          );
        }
        if (!lstat.isDirectory()) {
          throw new SafePathError(
            `Pack directory path is not a directory: ${parentRel}`,
            403
          );
        }
        const realParentDir = await fs.realpath(parentDir);
        if (!isStrictlyContained(realDataDir, realParentDir)) {
          throw new SafePathError(
            `Resolved pack directory escapes data directory: ${parentRel}`,
            403
          );
        }
      }
    }

    for (const relPath of stagedFiles) {
      const src = path.join(stagingDir, relPath);
      const dest = path.join(realDataDir, relPath);
      const bytes = await fs.readFile(src);
      await writeBufferAtomic(dest, bytes);
    }

    if (mode === "replace") {
      const existingFiles = await listAllowlistedFiles(realDataDir);
      for (const relPath of existingFiles) {
        if (!stagedSet.has(relPath)) {
          await fs.rm(path.join(realDataDir, relPath), { force: true });
        }
      }
    }
  } finally {
    await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function exportDataPackTarGz(dataDir: string): Promise<Buffer> {
  const files = await listAllowlistedFiles(dataDir);
  const pack = tarStream.pack();
  const gzip = zlib.createGzip();

  const chunksPromise = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    gzip.on("data", (chunk: Buffer) => chunks.push(chunk));
    gzip.on("end", () => resolve(Buffer.concat(chunks)));
    gzip.on("error", reject);
    pack.on("error", reject);
  });

  pack.pipe(gzip);

  for (const relPath of files) {
    const absPath = path.join(dataDir, relPath);
    const content = await fs.readFile(absPath);
    await new Promise<void>((resolve, reject) => {
      pack.entry({ name: relPath, size: content.length }, content, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  pack.finalize();
  return chunksPromise;
}
