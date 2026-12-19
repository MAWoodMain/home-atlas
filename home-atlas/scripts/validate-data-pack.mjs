import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  validateEntitiesFile,
  validateLayer,
  validateManifest
} from "@home-atlas/shared";

function isStrictlyContained(rootDir, targetPath) {
  const rel = path.relative(rootDir, targetPath);
  return Boolean(rel && rel !== "." && !rel.startsWith("..") && !path.isAbsolute(rel));
}

function resolveContainedPath(rootDir, relPath, label, errors) {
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

  if (fs.existsSync(resolvedTarget)) {
    const realRoot = fs.realpathSync(resolvedRoot);
    const realTarget = fs.realpathSync(resolvedTarget);
    if (!isStrictlyContained(realRoot, realTarget)) {
      errors.push(`${label}: symlink "${relPath}" escapes dataDir`);
      return null;
    }
  }

  return resolvedTarget;
}

function readJsonFile(filePath, label, errors) {
  if (!fs.existsSync(filePath)) {
    errors.push(`${label}: file does not exist (${filePath})`);
    return null;
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    errors.push(`${label}: unable to stat file (${err instanceof Error ? err.message : String(err)})`);
    return null;
  }
  if (!stat.isFile()) {
    errors.push(`${label}: expected a regular file (${filePath})`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    errors.push(`${label}: invalid JSON (${err instanceof Error ? err.message : String(err)})`);
    return null;
  }
}

function assertFileExists(filePath, label, errors) {
  if (!fs.existsSync(filePath)) {
    errors.push(`${label}: referenced file not found (${filePath})`);
    return false;
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    errors.push(`${label}: referenced path is not a file (${filePath})`);
    return false;
  }
  return true;
}

/**
 * Validate a Home Atlas data pack directory against JSON schemas and referential integrity rules.
 */
export function validateDataPack(dataDir) {
  const errors = [];
  const resolvedDir = path.resolve(dataDir);

  if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
    return {
      valid: false,
      errors: [`dataDir does not exist or is not a directory: ${resolvedDir}`]
    };
  }

  const manifestPath = path.join(resolvedDir, "manifest.json");
  const manifest = readJsonFile(manifestPath, "manifest.json", errors);
  if (!manifest) {
    return { valid: false, errors };
  }

  const manifestCheck = validateManifest(manifest);
  if (!manifestCheck.valid) {
    for (const msg of manifestCheck.errors) {
      errors.push(`manifest.json: ${msg}`);
    }
    return { valid: false, errors };
  }

  const loadedLayers = new Map();
  for (const layerRel of manifest.layers) {
    const layerPath = resolveContainedPath(resolvedDir, layerRel, `manifest.layers[${layerRel}]`, errors);
    if (!layerPath) continue;

    const layer = readJsonFile(layerPath, layerRel, errors);
    if (!layer) continue;

    const layerCheck = validateLayer(layer);
    if (!layerCheck.valid) {
      for (const msg of layerCheck.errors) {
        errors.push(`${layerRel}: ${msg}`);
      }
      continue;
    }

    if (loadedLayers.has(layer.id)) {
      errors.push(`${layerRel}: duplicate layer id "${layer.id}"`);
      continue;
    }
    loadedLayers.set(layer.id, { layer, layerRel });

    if (layer.asset) {
      const assetPath = resolveContainedPath(resolvedDir, layer.asset, `${layerRel}.asset`, errors);
      if (assetPath) {
        assertFileExists(assetPath, `${layerRel}.asset (${layer.asset})`, errors);
      }
    }

    if (Array.isArray(layer.variants)) {
      const variantIds = new Set();
      for (const variant of layer.variants) {
        if (variantIds.has(variant.id)) {
          errors.push(`${layerRel}: duplicate variant id "${variant.id}"`);
        }
        variantIds.add(variant.id);

        const variantAssetPath = resolveContainedPath(
          resolvedDir,
          variant.asset,
          `${layerRel}.variants[${variant.id}].asset`,
          errors
        );
        if (variantAssetPath) {
          assertFileExists(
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
    if (layer.kind === "child" && !loadedLayers.has(layer.parentLayerId)) {
      errors.push(
        `${layerRel}: child layer parentLayerId "${layer.parentLayerId}" does not exist`
      );
    }
  }

  const seenCollections = new Set();
  const allEntityIds = new Map();
  let totalEntities = 0;

  for (const col of manifest.collections) {
    if (seenCollections.has(col.id)) {
      errors.push(`manifest.json: duplicate collection id "${col.id}"`);
    }
    seenCollections.add(col.id);

    const colPath = resolveContainedPath(
      resolvedDir,
      col.file,
      `manifest.collections[${col.id}].file`,
      errors
    );
    if (!colPath) continue;

    const entitiesFile = readJsonFile(colPath, col.file, errors);
    if (!entitiesFile) continue;

    const entitiesCheck = validateEntitiesFile(entitiesFile);
    if (!entitiesCheck.valid) {
      for (const msg of entitiesCheck.errors) {
        errors.push(`${col.file}: ${msg}`);
      }
      continue;
    }

    if (entitiesFile.collection !== col.id) {
      errors.push(
        `${col.file}: collection "${entitiesFile.collection}" does not match manifest collection "${col.id}"`
      );
    }

    const collectionEntityIds = new Set();
    for (const entity of entitiesFile.entities) {
      totalEntities += 1;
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
        const notePath = resolveContainedPath(
          resolvedDir,
          entity.noteFile,
          `${col.file} (${entity.id}).noteFile`,
          errors
        );
        if (notePath) {
          assertFileExists(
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
    errors,
    summary: {
      dataDir: resolvedDir,
      layers: loadedLayers.size,
      collections: manifest.collections.length,
      entities: totalEntities
    }
  };
}

function isMainModule(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(fs.realpathSync(process.argv[1])).href === metaUrl;
  } catch {
    return false;
  }
}

if (isMainModule(import.meta.url)) {
  const targetArg = process.argv[2];
  const dataDir = targetArg ? path.resolve(process.cwd(), targetArg) : path.resolve(process.cwd(), "demo-data");
  const result = validateDataPack(dataDir);
  if (result.valid) {
    console.log(
      `Data pack valid (${result.summary.layers} layers, ${result.summary.collections} collections, ${result.summary.entities} entities): ${result.summary.dataDir}`
    );
    process.exit(0);
  } else {
    console.error(`Data pack validation failed with ${result.errors.length} error(s):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
}
