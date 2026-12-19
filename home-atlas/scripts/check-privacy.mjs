import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(__dirname, "../..");

const SKIP_DIRS = new Set([".git", "node_modules", "dist", ".superpowers"]);
const SKIP_FILES = new Set(["package-lock.json"]);
const DEMO_ASSET_ALLOWLIST = new Set([
  "street-satellite.svg",
  "street-map.svg",
  "floor-upper.svg",
  "floor-ground.svg"
]);
const BINARY_IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const UK_POSTCODE_REGEX = /(?<!#)\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/gi;
const LAT_LON_REGEX =
  /(?<![\w.])-?(?:[1-8]?\d)\.\d{4,}\s*,\s*-?(?:1[0-7]\d|[1-9]?\d)\.\d{4,}\b/g;

const GENERIC_STOPWORDS = new Set([
  "home",
  "atlas",
  "home atlas",
  "close",
  "road",
  "lane",
  "street",
  "avenue",
  "drive",
  "way",
  "grove",
  "court",
  "place",
  "house",
  "number",
  "north",
  "south",
  "east",
  "west",
  "floor",
  "upper",
  "ground",
  "utility",
  "boiler",
  "water",
  "electricity",
  "broadband",
  "internet",
  "refuse",
  "recycling",
  "garden",
  "general",
  "bins",
  "local",
  "info",
  "starter",
  "template",
  "editable",
  "notes",
  "none",
  "unknown",
  "tbc",
  "empty",
  "vacant",
  "owner",
  "resident",
  "residents",
  "neighbour",
  "neighbor",
  "detached",
  "semi",
  "terraced",
  "demo",
  "oakwood",
  "meadowbrook",
  "oakwood close",
  "xx00 0xx",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
  "weekly",
  "fortnightly",
  "seasonal",
  "metered",
  "standard",
  "variable",
  "private",
  "data",
  "pack",
  "details",
  "update",
  "placeholder",
  "street & neighbours",
  "rooms & fixtures",
  "utilities & meters",
  "bins & schedules",
  "local info",
  "555-0102",
  "555-0104",
  "555-0106",
  "555-0108",
  "555-0110",
  "555-0112",
  "555-0114",
  "555-0116",
  "555-0200",
  "555-0215",
  "555-0244"
]);

function isForbiddenName(name) {
  return (
    name === ".env" ||
    name.startsWith(".env.") ||
    name === "home-atlas-data" ||
    name === ".privacy-denylist.local"
  );
}

function isBinaryBuffer(buf) {
  const sampleLen = Math.min(buf.length, 8192);
  for (let i = 0; i < sampleLen; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function normalizePostcode(raw) {
  return raw.toUpperCase().replace(/\s+/g, " ").trim();
}

function addCandidateTerm(terms, raw) {
  if (typeof raw !== "string") return;
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (cleaned.length < 4) return;
  const lower = cleaned.toLowerCase();
  if (GENERIC_STOPWORDS.has(lower)) return;
  if (/^\d+(?:[.-]\d+)*$/.test(lower)) return;
  terms.add(lower);
}

function extractPrivateData(privateDataDir) {
  const resolvedPrivate = path.resolve(privateDataDir);
  if (!fs.existsSync(resolvedPrivate) || !fs.statSync(resolvedPrivate).isDirectory()) {
    throw new Error(`Private data directory does not exist: ${resolvedPrivate}`);
  }

  const terms = new Set();
  const assetHashes = new Map();

  const manifestPath = path.join(resolvedPrivate, "manifest.json");
  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      if (typeof manifest.title === "string") {
        for (const part of manifest.title.split(/[—–,-]/)) {
          addCandidateTerm(terms, part);
        }
      }
      if (typeof manifest.subtitle === "string") {
        for (const part of manifest.subtitle.split(/[—–,]/)) {
          addCandidateTerm(terms, part);
        }
        const postcodes = manifest.subtitle.match(UK_POSTCODE_REGEX) ?? [];
        for (const pc of postcodes) {
          addCandidateTerm(terms, normalizePostcode(pc));
        }
      }
    } catch {
      // Ignore malformed manifest in private extraction; other files still checked
    }
  }

  const entitiesDir = path.join(resolvedPrivate, "entities");
  if (fs.existsSync(entitiesDir) && fs.statSync(entitiesDir).isDirectory()) {
    for (const entry of fs.readdirSync(entitiesDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      try {
        const parsed = JSON.parse(
          fs.readFileSync(path.join(entitiesDir, entry.name), "utf8")
        );
        const entities = Array.isArray(parsed.entities) ? parsed.entities : [];
        for (const entity of entities) {
          if (
            typeof entity.title === "string" &&
            (entity.collection === "houses" || entity.collection === "local")
          ) {
            const strippedTitle = entity.title.replace(/\s*\(Home\)\s*$/i, "").trim();
            addCandidateTerm(terms, strippedTitle);
            const streetMatch = /^\d+[a-zA-Z]?\s+(.+)$/.exec(strippedTitle);
            if (streetMatch) {
              addCandidateTerm(terms, streetMatch[1]);
            }
          }

          const fields = entity.fields && typeof entity.fields === "object" ? entity.fields : {};
          const identityKeys = [
            "street",
            "postcode",
            "residents",
            "address",
            "contact",
            "accountRef",
            "provider"
          ];
          for (const key of identityKeys) {
            const val = fields[key];
            if (typeof val !== "string") continue;
            addCandidateTerm(terms, val);
            if (key === "postcode") {
              addCandidateTerm(terms, normalizePostcode(val));
              addCandidateTerm(terms, val.replace(/\s+/g, ""));
            }
            if (key === "residents" || key === "address") {
              for (const part of val.split(/[,&/;]+/)) {
                addCandidateTerm(terms, part);
                if (key === "residents") {
                  for (const word of part.trim().split(/\s+/)) {
                    addCandidateTerm(terms, word);
                  }
                }
              }
            }
          }

          const serialized = JSON.stringify(entity);
          for (const pc of serialized.match(UK_POSTCODE_REGEX) ?? []) {
            addCandidateTerm(terms, normalizePostcode(pc));
          }
        }
      } catch {
        // Skip unparseable file
      }
    }
  }

  const notesDir = path.join(resolvedPrivate, "notes");
  if (fs.existsSync(notesDir) && fs.statSync(notesDir).isDirectory()) {
    for (const entry of fs.readdirSync(notesDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
      const md = fs.readFileSync(path.join(notesDir, entry.name), "utf8");
      for (const pc of md.match(UK_POSTCODE_REGEX) ?? []) {
        addCandidateTerm(terms, normalizePostcode(pc));
      }
    }
  }

  const assetsDir = path.join(resolvedPrivate, "assets");
  if (fs.existsSync(assetsDir) && fs.statSync(assetsDir).isDirectory()) {
    const walkAssets = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walkAssets(fullPath);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          const buf = fs.readFileSync(fullPath);
          if (ext !== ".svg" || isBinaryBuffer(buf)) {
            const hash = crypto.createHash("sha256").update(buf).digest("hex");
            const rel = path.relative(resolvedPrivate, fullPath);
            assetHashes.set(hash, rel);
          }
        }
      }
    };
    walkAssets(assetsDir);
  }

  return {
    terms: Array.from(terms),
    assetHashes
  };
}

function checkDemoAssetAllowlist(repoRoot, errors) {
  const candidates = [
    path.join(repoRoot, "home-atlas", "demo-data", "assets"),
    path.join(repoRoot, "demo-data", "assets")
  ];
  const checked = new Set();

  for (const assetsDir of candidates) {
    if (!fs.existsSync(assetsDir)) continue;
    const real = fs.realpathSync(assetsDir);
    if (checked.has(real)) continue;
    checked.add(real);

    if (!fs.statSync(assetsDir).isDirectory()) {
      errors.push(`Expected directory for demo assets: ${path.relative(repoRoot, assetsDir)}`);
      continue;
    }

    for (const entry of fs.readdirSync(assetsDir, { withFileTypes: true })) {
      const rel = path.relative(repoRoot, path.join(assetsDir, entry.name));
      if (!entry.isFile()) {
        errors.push(`Unexpected non-file entry in demo-data/assets: ${rel}`);
        continue;
      }
      if (!DEMO_ASSET_ALLOWLIST.has(entry.name)) {
        errors.push(`Asset not in demo-data/assets allowlist: ${rel}`);
      }
    }
  }
}

/**
 * Run Tier 1 (public repo rules) and optional Tier 2 (private data pack cross-check) privacy checks.
 */
export function checkPrivacy(options = {}) {
  const repoDir = path.resolve(options.repoDir ?? DEFAULT_REPO_ROOT);
  const privateDataDir =
    "privateDataDir" in options ? options.privateDataDir : process.env.PRIVATE_DATA_DIR;

  const errors = [];
  if (!fs.existsSync(repoDir) || !fs.statSync(repoDir).isDirectory()) {
    return {
      valid: false,
      errors: [`repoDir does not exist or is not a directory: ${repoDir}`],
      scannedFiles: 0,
      tier2Active: false
    };
  }

  let tier2Data = null;
  if (privateDataDir) {
    try {
      tier2Data = extractPrivateData(privateDataDir);
    } catch (err) {
      return {
        valid: false,
        errors: [err instanceof Error ? err.message : String(err)],
        scannedFiles: 0,
        tier2Active: true
      };
    }
  }

  checkDemoAssetAllowlist(repoDir, errors);

  let scannedFiles = 0;

  function walkRepo(currentDir) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(repoDir, fullPath);

      if (isForbiddenName(entry.name)) {
        errors.push(`Forbidden private file or directory present: ${relPath}`);
        continue;
      }

      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walkRepo(fullPath);
        continue;
      }

      if (!entry.isFile()) continue;
      if (SKIP_FILES.has(entry.name)) continue;

      scannedFiles += 1;

      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_IMAGE_EXTS.has(ext)) {
        errors.push(`Unexpected binary image in public repo: ${relPath}`);
      }

      const buf = fs.readFileSync(fullPath);

      if (tier2Data && tier2Data.assetHashes.size > 0) {
        const hash = crypto.createHash("sha256").update(buf).digest("hex");
        if (tier2Data.assetHashes.has(hash)) {
          errors.push(
            `Tier 2 binary asset SHA-256 match (${tier2Data.assetHashes.get(hash)}) in ${relPath}`
          );
        }
      }

      if (isBinaryBuffer(buf)) continue;

      const text = buf.toString("utf8");

      const postcodeMatches = text.match(UK_POSTCODE_REGEX) ?? [];
      for (const match of postcodeMatches) {
        const normalized = normalizePostcode(match);
        if (normalized !== "XX00 0XX") {
          errors.push(`Real-format UK postcode detected in ${relPath}: "${match}"`);
        }
      }

      const coordMatches = text.match(LAT_LON_REGEX) ?? [];
      for (const match of coordMatches) {
        errors.push(`Decimal lat/lon coordinate pair detected in ${relPath}: "${match}"`);
      }

      if (tier2Data && tier2Data.terms.length > 0) {
        const lowerText = text.toLowerCase();
        for (const term of tier2Data.terms) {
          if (lowerText.includes(term)) {
            errors.push(`Tier 2 private string leak ("${term}") detected in ${relPath}`);
          }
        }
      }
    }
  }

  walkRepo(repoDir);

  return {
    valid: errors.length === 0,
    errors,
    scannedFiles,
    tier2Active: Boolean(tier2Data),
    tier2TermCount: tier2Data ? tier2Data.terms.length : 0,
    tier2AssetCount: tier2Data ? tier2Data.assetHashes.size : 0
  };
}

function parseCliArgs(argv) {
  let repoDir;
  let privateDataDir;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--repo-dir" && argv[i + 1]) {
      repoDir = argv[++i];
    } else if (arg === "--private-dir" && argv[i + 1]) {
      privateDataDir = argv[++i];
    }
  }
  const opts = {};
  if (repoDir) opts.repoDir = repoDir;
  if (privateDataDir !== undefined) opts.privateDataDir = privateDataDir;
  return opts;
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
  const opts = parseCliArgs(process.argv.slice(2));
  const result = checkPrivacy(opts);
  if (result.valid) {
    const tierNote = result.tier2Active
      ? ` + Tier 2 (${result.tier2TermCount} private terms, ${result.tier2AssetCount} binary hashes)`
      : "";
    console.log(`Privacy check passed (${result.scannedFiles} files scanned${tierNote}).`);
    process.exit(0);
  } else {
    console.error(`Privacy check failed with ${result.errors.length} issue(s):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
}
