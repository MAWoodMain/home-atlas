import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ADDON_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(ADDON_DIR, "..");
const DEMO_DIR = path.join(ADDON_DIR, "demo-data");
const SCRIPTS_DIR = path.join(ADDON_DIR, "scripts");

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function copyDirRecursive(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("validate-data-pack.mjs", () => {
  it("passes on the public demo-data pack", async () => {
    const { validateDataPack } = await import(
      path.join(SCRIPTS_DIR, "validate-data-pack.mjs")
    );
    const result = validateDataPack(DEMO_DIR);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("fails on a temp copy with a missing asset file", async () => {
    const { validateDataPack } = await import(
      path.join(SCRIPTS_DIR, "validate-data-pack.mjs")
    );
    const copy = makeTempDir("ha-validate-missing-asset-");
    copyDirRecursive(DEMO_DIR, copy);
    fs.rmSync(path.join(copy, "assets", "floor-upper.svg"));

    const result = validateDataPack(copy);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e: string) => e.includes("floor-upper.svg"))).toBe(true);
  });

  it("fails on a temp copy with a broken noteFile reference", async () => {
    const { validateDataPack } = await import(
      path.join(SCRIPTS_DIR, "validate-data-pack.mjs")
    );
    const copy = makeTempDir("ha-validate-broken-note-");
    copyDirRecursive(DEMO_DIR, copy);
    fs.rmSync(path.join(copy, "notes", "bins.md"));

    const result = validateDataPack(copy);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e: string) => e.includes("notes/bins.md"))).toBe(true);
  });

  it("fails on broken parentLayerId, broken entity layerId, and duplicate entity id", async () => {
    const { validateDataPack } = await import(
      path.join(SCRIPTS_DIR, "validate-data-pack.mjs")
    );
    const copy = makeTempDir("ha-validate-refs-");
    copyDirRecursive(DEMO_DIR, copy);

    const floorGroundPath = path.join(copy, "layers", "floor-ground.json");
    const floorGround = JSON.parse(fs.readFileSync(floorGroundPath, "utf8"));
    floorGround.parentLayerId = "nonexistent-street";
    fs.writeFileSync(floorGroundPath, JSON.stringify(floorGround, null, 2));

    const roomsPath = path.join(copy, "entities", "rooms.json");
    const rooms = JSON.parse(fs.readFileSync(roomsPath, "utf8"));
    rooms.entities[0].layerId = "nonexistent-floor";
    rooms.entities[1].id = rooms.entities[0].id;
    fs.writeFileSync(roomsPath, JSON.stringify(rooms, null, 2));

    const result = validateDataPack(copy);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e: string) => e.includes("nonexistent-street"))).toBe(true);
    expect(result.errors.some((e: string) => e.includes("nonexistent-floor"))).toBe(true);
    expect(result.errors.some((e: string) => e.toLowerCase().includes("duplicate"))).toBe(true);
  });

  it("fails on symlink escape, schema violation (peelFullScale <= peelStartScale), and cross-collection duplicate entity id", async () => {
    const { validateDataPack } = await import(
      path.join(SCRIPTS_DIR, "validate-data-pack.mjs")
    );

    // 1. Symlink escape
    const symlinkCopy = makeTempDir("ha-validate-symlink-");
    copyDirRecursive(DEMO_DIR, symlinkCopy);
    const outsideDir = makeTempDir("ha-validate-outside-");
    const outsideFile = path.join(outsideDir, "secret.md");
    fs.writeFileSync(outsideFile, "# Secret outside file\n");
    fs.rmSync(path.join(symlinkCopy, "notes", "bins.md"));
    fs.symlinkSync(outsideFile, path.join(symlinkCopy, "notes", "bins.md"));

    const symlinkRes = validateDataPack(symlinkCopy);
    expect(symlinkRes.valid).toBe(false);
    expect(symlinkRes.errors.some((e: string) => e.includes("escapes dataDir"))).toBe(true);

    // 2. Schema violation: peelFullScale <= peelStartScale
    const schemaCopy = makeTempDir("ha-validate-schema-");
    copyDirRecursive(DEMO_DIR, schemaCopy);
    const manifestPath = path.join(schemaCopy, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    manifest.zoomTransitions.peelFullScale = manifest.zoomTransitions.peelStartScale;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

    const schemaRes = validateDataPack(schemaCopy);
    expect(schemaRes.valid).toBe(false);
    expect(schemaRes.errors.some((e: string) => e.includes("peelFullScale"))).toBe(true);

    // 3. Cross-collection duplicate entity id
    const dupCopy = makeTempDir("ha-validate-cross-dup-");
    copyDirRecursive(DEMO_DIR, dupCopy);
    const rooms = JSON.parse(fs.readFileSync(path.join(dupCopy, "entities", "rooms.json"), "utf8"));
    const utilitiesPath = path.join(dupCopy, "entities", "utilities.json");
    const utilities = JSON.parse(fs.readFileSync(utilitiesPath, "utf8"));
    utilities.entities[0].id = rooms.entities[0].id;
    fs.writeFileSync(utilitiesPath, JSON.stringify(utilities, null, 2));

    const dupRes = validateDataPack(dupCopy);
    expect(dupRes.valid).toBe(false);
    expect(
      dupRes.errors.some(
        (e: string) => e.includes("duplicate entity id") && e.includes("rooms")
      )
    ).toBe(true);
  });

  it("exits 0 on demo-data and 1 on invalid pack via CLI", () => {
    const scriptPath = path.join(SCRIPTS_DIR, "validate-data-pack.mjs");
    const okOut = execFileSync("node", [scriptPath, DEMO_DIR], {
      cwd: ADDON_DIR,
      encoding: "utf8"
    });
    expect(okOut).toContain("valid");

    const broken = makeTempDir("ha-validate-cli-fail-");
    expect(() =>
      execFileSync("node", [scriptPath, broken], {
        cwd: ADDON_DIR,
        encoding: "utf8",
        stdio: "pipe"
      })
    ).toThrow();
  });
});

describe("check-privacy.mjs", () => {
  it("passes on the clean public repository", async () => {
    const { checkPrivacy } = await import(path.join(SCRIPTS_DIR, "check-privacy.mjs"));
    const result = checkPrivacy({ repoDir: REPO_ROOT, privateDataDir: undefined });
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("fails on a temp fixture containing a real-format UK postcode, while allowing XX00 0XX and SVG hex colors", async () => {
    const { checkPrivacy } = await import(path.join(SCRIPTS_DIR, "check-privacy.mjs"));

    const cleanRepo = makeTempDir("ha-privacy-clean-");
    fs.mkdirSync(path.join(cleanRepo, "home-atlas", "demo-data", "assets"), { recursive: true });
    fs.writeFileSync(
      path.join(cleanRepo, "home-atlas", "demo-data", "assets", "street-satellite.svg"),
      '<svg><rect fill="#f7f8fa"/><rect fill="#b9c7ac"/></svg>'
    );
    fs.writeFileSync(
      path.join(cleanRepo, "home-atlas", "demo-data", "assets", "street-map.svg"),
      "<svg/>"
    );
    fs.writeFileSync(
      path.join(cleanRepo, "home-atlas", "demo-data", "assets", "floor-upper.svg"),
      "<svg/>"
    );
    fs.writeFileSync(
      path.join(cleanRepo, "home-atlas", "demo-data", "assets", "floor-ground.svg"),
      "<svg/>"
    );
    fs.writeFileSync(
      path.join(cleanRepo, "README.md"),
      "Fictional postcode: XX00 0XX and XX000XX\nCSS colors: #f7f8fa #AB12CD\n"
    );

    const cleanRes = checkPrivacy({ repoDir: cleanRepo, privateDataDir: undefined });
    expect(cleanRes.valid).toBe(true);

    const pcPart1 = "SW1A";
    const pcPart2 = "1AA";
    const dirtyPostcode = `${pcPart1} ${pcPart2}`;
    fs.writeFileSync(
      path.join(cleanRepo, "notes.txt"),
      `Do not leak ${dirtyPostcode} into public repo.\n`
    );

    const dirtyRes = checkPrivacy({ repoDir: cleanRepo, privateDataDir: undefined });
    expect(dirtyRes.valid).toBe(false);
    expect(dirtyRes.errors.some((e: string) => e.includes("notes.txt"))).toBe(true);

    // Hash-prefixed postcode, underscore-delimited, and concatenated underscore-prefixed postcodes
    fs.rmSync(path.join(cleanRepo, "notes.txt"));
    for (const variant of [
      `#${pcPart1} ${pcPart2}`,
      `home_${pcPart1}_${pcPart2}`,
      `addr_${pcPart1}${pcPart2}`
    ]) {
      fs.writeFileSync(path.join(cleanRepo, "variant.txt"), `value=${variant}\n`);
      const variantRes = checkPrivacy({ repoDir: cleanRepo, privateDataDir: undefined });
      expect(variantRes.valid).toBe(false);
      expect(variantRes.errors.some((e: string) => e.includes("variant.txt"))).toBe(true);
    }
  });

  it("fails on keyed, quoted, space-separated, boundary lat/lon literals, while ignoring normalized [0, 1] pairs", async () => {
    const { checkPrivacy } = await import(path.join(SCRIPTS_DIR, "check-privacy.mjs"));

    const safeRepo = makeTempDir("ha-privacy-norm-");
    fs.writeFileSync(
      path.join(safeRepo, "norm.json"),
      JSON.stringify({ x: 0.525, y: 0.74, pos: [0.2625, 0.74] })
    );
    expect(checkPrivacy({ repoDir: safeRepo, privateDataDir: undefined }).valid).toBe(true);

    const lat1 = "51.5007";
    const lon1 = "-0.1246";
    const ukLon = "-0.1276";
    const ukLat = "51.5072";
    const usLon = "-122.4194";
    const usLat = "37.7749";
    const latShort = "51.501";
    const lonShort = "-0.125";
    const bLat = "90" + ".0000";
    const bLon = "180" + ".0000";
    const coordPayloads = [
      JSON.stringify({ lat: Number(lat1), lon: Number(lon1) }),
      `lat=${lat1}&lon=${lon1}`,
      `"${lat1}", "${lon1}"`,
      `${lat1} ${lon1}`,
      `${latShort}, ${lonShort}`,
      `coord_${lat1},${lon1}`,
      `${bLat}, ${bLon}`,
      `${ukLon}, ${ukLat}`,
      `[${ukLon}, ${ukLat}]`,
      `${usLon}, ${usLat}`
    ];

    for (const payload of coordPayloads) {
      const repo = makeTempDir("ha-privacy-coords-");
      fs.writeFileSync(path.join(repo, "leak.txt"), payload);
      const res = checkPrivacy({ repoDir: repo, privateDataDir: undefined });
      expect(res.valid).toBe(false);
      expect(res.errors.some((e: string) => e.includes("leak.txt"))).toBe(true);
    }
  });

  it("catches private HA domains, SVG base64 images, expanded binary image exts, and UTF-16 BOM text leaks", async () => {
    const { checkPrivacy } = await import(path.join(SCRIPTS_DIR, "check-privacy.mjs"));

    // HA domains
    const domainRepo = makeTempDir("ha-privacy-domain-");
    const nabuDomain = ["myhome", "ui", "nabu", "casa"].join(".");
    const duckDomain = ["myhome", "duckdns", "org"].join(".");
    fs.writeFileSync(
      path.join(domainRepo, "ha.txt"),
      `https://${nabuDomain}/ and https://${duckDomain}/\n`
    );
    const domainRes = checkPrivacy({ repoDir: domainRepo, privateDataDir: undefined });
    expect(domainRes.valid).toBe(false);
    expect(domainRes.errors.filter((e: string) => e.includes("ha.txt")).length).toBe(2);

    // SVG base64 image + .gif binary extension
    const mediaRepo = makeTempDir("ha-privacy-media-");
    const dataUriPrefix = ["data:image/png", "base64,"].join(";");
    fs.writeFileSync(
      path.join(mediaRepo, "plan.svg"),
      `<svg><image href="${dataUriPrefix}AAAA"/></svg>`
    );
    fs.writeFileSync(path.join(mediaRepo, "photo.gif"), Buffer.from("GIF89a"));
    const mediaRes = checkPrivacy({ repoDir: mediaRepo, privateDataDir: undefined });
    expect(mediaRes.valid).toBe(false);
    expect(mediaRes.errors.some((e: string) => e.includes("plan.svg"))).toBe(true);
    expect(mediaRes.errors.some((e: string) => e.includes("photo.gif"))).toBe(true);

    // UTF-16 LE BOM encoded postcode leak
    const utf16Repo = makeTempDir("ha-privacy-utf16-");
    const leakedPc = ["SW1A", "1AA"].join(" ");
    const utf16Le = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(`Secret: ${leakedPc}\n`, "utf16le")
    ]);
    fs.writeFileSync(path.join(utf16Repo, "wide.txt"), utf16Le);
    const utf16Res = checkPrivacy({ repoDir: utf16Repo, privateDataDir: undefined });
    expect(utf16Res.valid).toBe(false);
    expect(utf16Res.errors.some((e: string) => e.includes("wide.txt"))).toBe(true);
  });

  it("enforces demo-data/assets allowlist, rejects binary images, and rejects forbidden private files", async () => {
    const { checkPrivacy } = await import(path.join(SCRIPTS_DIR, "check-privacy.mjs"));

    const repo = makeTempDir("ha-privacy-assets-");
    const assetsDir = path.join(repo, "home-atlas", "demo-data", "assets");
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, "street-satellite.svg"), "<svg/>");
    fs.writeFileSync(path.join(assetsDir, "extra-image.png"), Buffer.from([137, 80, 78, 71]));
    fs.writeFileSync(path.join(repo, ".env.local"), "TOKEN=secret\n");

    const res = checkPrivacy({ repoDir: repo, privateDataDir: undefined });
    expect(res.valid).toBe(false);
    expect(res.errors.some((e: string) => e.includes("extra-image.png"))).toBe(true);
    expect(res.errors.some((e: string) => e.includes(".env.local"))).toBe(true);
  });

  it("in PRIVATE_DATA_DIR mode catches leaked street names, postcodes, resident names, and binary asset SHA-256 hashes", async () => {
    const { checkPrivacy } = await import(path.join(SCRIPTS_DIR, "check-privacy.mjs"));

    const privateDir = makeTempDir("ha-private-pack-");
    fs.mkdirSync(path.join(privateDir, "entities"), { recursive: true });
    fs.mkdirSync(path.join(privateDir, "assets"), { recursive: true });
    fs.mkdirSync(path.join(privateDir, "notes"), { recursive: true });

    const secretStreet = ["Bramblewick", "Gardens"].join(" ");
    const secretPostcode = ["OX1", "4QR"].join(" ");
    const secretPostcodeCompact = ["OX1", "4QR"].join("");
    const secretResident = ["Bartholomew", "Crumpet"].join(" ");
    const secretPhone = ["01234", "987654"].join(" ");

    fs.writeFileSync(
      path.join(privateDir, "manifest.json"),
      JSON.stringify({
        version: 1,
        title: `9 ${secretStreet}`,
        subtitle: `${secretStreet}, ${secretPostcode}`
      })
    );
    fs.writeFileSync(
      path.join(privateDir, "entities", "houses.json"),
      JSON.stringify({
        collection: "houses",
        entities: [
          {
            id: "house-9",
            title: `9 ${secretStreet}`,
            fields: {
              street: secretStreet,
              postcode: secretPostcode,
              residents: secretResident,
              phone: secretPhone
            },
            occupants: [
              {
                id: "occ-priv-1",
                kind: "pet",
                name: "Snickerdoodle",
                confidence: "confirmed"
              }
            ]
          }
        ]
      })
    );
    const secretPngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 99, 88, 77, 66]);
    fs.writeFileSync(path.join(privateDir, "assets", "street-satellite.png"), secretPngBytes);
    const secretSvgContent = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="123" height="456"/></svg>';
    fs.writeFileSync(path.join(privateDir, "assets", "floor-private.svg"), secretSvgContent);

    // Clean public repo passes Tier 2
    const publicRepo = makeTempDir("ha-public-tier2-");
    fs.writeFileSync(path.join(publicRepo, "README.md"), "Clean public documentation.\n");
    const cleanRes = checkPrivacy({ repoDir: publicRepo, privateDataDir: privateDir });
    expect(cleanRes.valid).toBe(true);

    // Leak street name in file content
    fs.writeFileSync(path.join(publicRepo, "docs.md"), `Near ${secretStreet.toLowerCase()} corner.\n`);
    const streetLeak = checkPrivacy({ repoDir: publicRepo, privateDataDir: privateDir });
    expect(streetLeak.valid).toBe(false);
    expect(streetLeak.errors.some((e: string) => e.includes("docs.md"))).toBe(true);
    fs.rmSync(path.join(publicRepo, "docs.md"));

    // Leak street name in filename/path
    fs.mkdirSync(path.join(publicRepo, "docs"), { recursive: true });
    const leakedFilePath = path.join(publicRepo, "docs", `${secretStreet}.md`);
    fs.writeFileSync(leakedFilePath, "Clean body.\n");
    const filenameLeak = checkPrivacy({ repoDir: publicRepo, privateDataDir: privateDir });
    expect(filenameLeak.valid).toBe(false);
    expect(filenameLeak.errors.some((e: string) => e.includes(`${secretStreet}.md`))).toBe(true);
    fs.rmSync(leakedFilePath);

    // Leak resident name & phone
    fs.writeFileSync(path.join(publicRepo, "sample.txt"), `Owner: ${secretResident}\n`);
    const residentLeak = checkPrivacy({ repoDir: publicRepo, privateDataDir: privateDir });
    expect(residentLeak.valid).toBe(false);
    expect(residentLeak.errors.some((e: string) => e.includes("sample.txt"))).toBe(true);
    fs.writeFileSync(path.join(publicRepo, "sample.txt"), `Tel: ${secretPhone}\n`);
    const phoneLeak = checkPrivacy({ repoDir: publicRepo, privateDataDir: privateDir });
    expect(phoneLeak.valid).toBe(false);
    expect(phoneLeak.errors.some((e: string) => e.includes("sample.txt"))).toBe(true);
    fs.writeFileSync(path.join(publicRepo, "sample.txt"), "Dog: Snickerdoodle\n");
    const occupantLeak = checkPrivacy({ repoDir: publicRepo, privateDataDir: privateDir });
    expect(occupantLeak.valid).toBe(false);
    expect(occupantLeak.errors.some((e: string) => e.includes("sample.txt"))).toBe(true);
    fs.rmSync(path.join(publicRepo, "sample.txt"));

    // Leak private postcode (space-stripped form)
    fs.writeFileSync(path.join(publicRepo, "pc.txt"), `Code: ${secretPostcodeCompact}\n`);
    const pcLeak = checkPrivacy({ repoDir: publicRepo, privateDataDir: privateDir });
    expect(pcLeak.valid).toBe(false);
    expect(pcLeak.errors.some((e: string) => e.includes("pc.txt"))).toBe(true);
    fs.rmSync(path.join(publicRepo, "pc.txt"));

    // Leak binary asset with identical SHA-256 hash under an innocuous non-image filename
    fs.writeFileSync(path.join(publicRepo, "blob.dat"), secretPngBytes);
    const hashLeak = checkPrivacy({ repoDir: publicRepo, privateDataDir: privateDir });
    expect(hashLeak.valid).toBe(false);
    expect(hashLeak.errors.some((e: string) => e.includes("blob.dat"))).toBe(true);
    fs.rmSync(path.join(publicRepo, "blob.dat"));

    // Leak private SVG hash under an innocuous filename
    fs.writeFileSync(path.join(publicRepo, "diagram.svg"), secretSvgContent);
    const svgHashLeak = checkPrivacy({ repoDir: publicRepo, privateDataDir: privateDir });
    expect(svgHashLeak.valid).toBe(false);
    expect(svgHashLeak.errors.some((e: string) => e.includes("diagram.svg"))).toBe(true);
    fs.rmSync(path.join(publicRepo, "diagram.svg"));

    // Malformed private JSON must fail closed
    const badPrivateDir = makeTempDir("ha-private-malformed-");
    fs.writeFileSync(path.join(badPrivateDir, "manifest.json"), "{ not valid json");
    const malformedRes = checkPrivacy({ repoDir: publicRepo, privateDataDir: badPrivateDir });
    expect(malformedRes.valid).toBe(false);
    expect(malformedRes.errors.some((e: string) => e.includes("manifest.json"))).toBe(true);
  });

  it("supports CLI exit codes via PRIVATE_DATA_DIR, --flag=value, and fails closed on bad CLI flags", () => {
    const scriptPath = path.join(SCRIPTS_DIR, "check-privacy.mjs");
    const privateDir = makeTempDir("ha-cli-private-");
    fs.mkdirSync(path.join(privateDir, "entities"), { recursive: true });
    const secretStreet = ["Thornbury", "Crescent"].join(" ");
    fs.writeFileSync(
      path.join(privateDir, "manifest.json"),
      JSON.stringify({ version: 1, title: secretStreet, subtitle: secretStreet })
    );

    const publicRepo = makeTempDir("ha-cli-public-");
    fs.writeFileSync(path.join(publicRepo, "README.md"), "Clean.\n");

    const okOut = execFileSync("node", [scriptPath, `--repo-dir=${publicRepo}`], {
      cwd: ADDON_DIR,
      env: { ...process.env, PRIVATE_DATA_DIR: privateDir },
      encoding: "utf8"
    });
    expect(okOut).toContain("Privacy check passed");

    fs.writeFileSync(path.join(publicRepo, "leak.md"), `${secretStreet}\n`);
    expect(() =>
      execFileSync("node", [scriptPath, "--repo-dir", publicRepo], {
        cwd: ADDON_DIR,
        env: { ...process.env, PRIVATE_DATA_DIR: privateDir },
        encoding: "utf8",
        stdio: "pipe"
      })
    ).toThrow();

    // Unknown flag & missing flag value must exit 1
    expect(() =>
      execFileSync("node", [scriptPath, "--unknown-flag"], {
        cwd: ADDON_DIR,
        encoding: "utf8",
        stdio: "pipe"
      })
    ).toThrow();

    expect(() =>
      execFileSync("node", [scriptPath, "--repo-dir"], {
        cwd: ADDON_DIR,
        encoding: "utf8",
        stdio: "pipe"
      })
    ).toThrow();
  });
});

describe("seed-from-capture.mjs", () => {
  it("builds a complete valid data pack from a synthetic capture JSON and two PNGs", async () => {
    const { seedFromCapture } = await import(
      path.join(SCRIPTS_DIR, "seed-from-capture.mjs")
    );
    const { validateDataPack } = await import(
      path.join(SCRIPTS_DIR, "validate-data-pack.mjs")
    );

    const workDir = makeTempDir("ha-seed-capture-");
    const satPath = path.join(workDir, "sat.png");
    const mapPath = path.join(workDir, "map.png");
    const outDir = path.join(workDir, "seeded-pack");
    const inputPath = path.join(workDir, "capture.json");

    fs.writeFileSync(satPath, Buffer.from([137, 80, 78, 71, 1, 2, 3, 4]));
    fs.writeFileSync(mapPath, Buffer.from([137, 80, 78, 71, 5, 6, 7, 8]));

    const syntheticStreet = ["Willowbrook", "Way"].join(" ");
    const syntheticPostcode = ["ZZ10", "9ZZ"].join(" ");
    fs.writeFileSync(
      inputPath,
      JSON.stringify({
        area: "Synthetic District",
        base_image_size_px: [1200, 900],
        scale_px_per_meter: 12.5,
        houses: [
          {
            id: "house-1",
            label: "1",
            street: syntheticStreet,
            postcode: syntheticPostcode,
            side: "north",
            type: "semi",
            x_norm: 0.25,
            y_norm: 0.35,
            verified: true
          },
          {
            id: "house-3",
            label: "3",
            street: syntheticStreet,
            postcode: syntheticPostcode,
            side: "south",
            type: "detached",
            x_norm: 0.55,
            y_norm: 0.65,
            verified: true
          }
        ]
      })
    );

    const homeAnchor = { x: 0.55, y: 0.65, width: 0.12, height: 0.12, rotationDeg: 10 };
    seedFromCapture({
      inputJsonPath: inputPath,
      satPath,
      mapPath,
      outDir,
      homeId: "house-3",
      homeAnchor,
      title: `3 ${syntheticStreet} — Home Atlas`
    });

    const validation = validateDataPack(outDir);
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(path.join(outDir, "manifest.json"), "utf8"));
    expect(manifest.homeEntityId).toBe("house-3");
    expect(manifest.title).toBe(`3 ${syntheticStreet} — Home Atlas`);

    const streetLayer = JSON.parse(
      fs.readFileSync(path.join(outDir, "layers", "street.json"), "utf8")
    );
    expect(streetLayer.dimensions).toEqual({
      width: 1200,
      height: 900,
      scalePxPerMeter: 12.5
    });

    const floorUpper = JSON.parse(
      fs.readFileSync(path.join(outDir, "layers", "floor-upper.json"), "utf8")
    );
    expect(floorUpper.anchor).toEqual(homeAnchor);
    expect(floorUpper.parentEntityId).toBe("house-3");

    const houses = JSON.parse(
      fs.readFileSync(path.join(outDir, "entities", "houses.json"), "utf8")
    );
    const home = houses.entities.find((h: { id: string }) => h.id === "house-3");
    expect(home.isHome).toBe(true);
    expect(home.noteFile).toBe("notes/home.md");

    expect(fs.existsSync(path.join(outDir, "assets", "street-satellite.png"))).toBe(true);
    expect(fs.existsSync(path.join(outDir, "assets", "street-map.png"))).toBe(true);
    const upperSvg = fs.readFileSync(path.join(outDir, "assets", "floor-upper.svg"), "utf8");
    const groundSvg = fs.readFileSync(path.join(outDir, "assets", "floor-ground.svg"), "utf8");
    expect(upperSvg).toContain("Starter");
    expect(upperSvg).toContain('viewBox="0 0 800 600"');
    expect(upperSvg).toContain('<rect x="0" y="0" width="800" height="22" fill="#1e293b"/>');
    expect(groundSvg).toContain('viewBox="0 0 800 600"');
    expect(groundSvg).toContain('<rect x="0" y="584" width="800" height="16" fill="#1e293b"/>');
    expect(fs.existsSync(path.join(outDir, "AGENTS.md"))).toBe(true);
  });

  it("supports CLI invocation and exits 0 with valid output", () => {
    const scriptPath = path.join(SCRIPTS_DIR, "seed-from-capture.mjs");
    const validateScript = path.join(SCRIPTS_DIR, "validate-data-pack.mjs");
    const workDir = makeTempDir("ha-seed-cli-");
    const satPath = path.join(workDir, "sat.png");
    const mapPath = path.join(workDir, "map.png");
    const outDir = path.join(workDir, "cli-pack");
    const inputPath = path.join(workDir, "capture.json");

    fs.writeFileSync(satPath, Buffer.from([137, 80, 78, 71, 9, 8]));
    fs.writeFileSync(mapPath, Buffer.from([137, 80, 78, 71, 7, 6]));
    fs.writeFileSync(
      inputPath,
      JSON.stringify({
        base_image_size_px: [800, 600],
        houses: [
          {
            id: "house-10",
            label: "10",
            street: "Elmfield Grove",
            postcode: "XX00 0XX",
            x_norm: 0.4,
            y_norm: 0.5
          }
        ]
      })
    );

    execFileSync(
      "node",
      [
        scriptPath,
        "--input-json",
        inputPath,
        "--sat",
        satPath,
        "--map",
        mapPath,
        "--out-dir",
        outDir,
        "--home-id",
        "house-10",
        "--home-anchor",
        JSON.stringify({ x: 0.4, y: 0.5, width: 0.14, height: 0.14, rotationDeg: 0 })
      ],
      { cwd: ADDON_DIR, encoding: "utf8" }
    );

    const validateOut = execFileSync("node", [validateScript, outDir], {
      cwd: ADDON_DIR,
      encoding: "utf8"
    });
    expect(validateOut).toContain("valid");
  });

  it("handles numeric and special-character house.label safely without XML-escaping Markdown, and rejects non-finite coordinates", async () => {
    const { seedFromCapture } = await import(
      path.join(SCRIPTS_DIR, "seed-from-capture.mjs")
    );
    const { validateDataPack } = await import(
      path.join(SCRIPTS_DIR, "validate-data-pack.mjs")
    );

    const workDir = makeTempDir("ha-seed-edge-");
    const satPath = path.join(workDir, "sat.png");
    const mapPath = path.join(workDir, "map.png");
    const outDir = path.join(workDir, "edge-pack");
    fs.writeFileSync(satPath, Buffer.from([137, 80, 78, 71, 1, 2]));
    fs.writeFileSync(mapPath, Buffer.from([137, 80, 78, 71, 3, 4]));

    seedFromCapture({
      inputData: {
        base_image_size_px: [800, 600],
        houses: [
          {
            id: "house-num",
            label: 7,
            street: "Fernbank Lane",
            x_norm: 0.25,
            y_norm: 0.4
          },
          {
            id: "house-home",
            label: "1 & 2",
            street: "Fernbank Lane",
            x_norm: 0.5,
            y_norm: 0.6
          }
        ]
      },
      satPath,
      mapPath,
      outDir,
      homeId: "house-home",
      homeAnchor: { x: 0.5, y: 0.6, width: 0.12, height: 0.12, rotationDeg: 0 }
    });

    expect(validateDataPack(outDir).valid).toBe(true);
    const homeMd = fs.readFileSync(path.join(outDir, "notes", "home.md"), "utf8");
    expect(homeMd).toContain("# Household Notes (1 & 2)");
    expect(homeMd).not.toContain("&amp;");

    expect(() =>
      seedFromCapture({
        inputData: {
          base_image_size_px: [800, 600],
          houses: [{ id: "h1", label: "1", x_norm: Number.NaN, y_norm: 0.5 }]
        },
        satPath,
        mapPath,
        outDir: makeTempDir("ha-seed-bad-coord-"),
        homeId: "h1",
        homeAnchor: { x: 0.5, y: 0.5, width: 0.1, height: 0.1, rotationDeg: 0 }
      })
    ).toThrow(/finite/);

    expect(() =>
      seedFromCapture({
        inputData: {
          base_image_size_px: [800, 600],
          houses: [{ id: "h1", label: "1", x_norm: 0.5, y_norm: 0.5 }]
        },
        satPath,
        mapPath,
        outDir: makeTempDir("ha-seed-bad-anchor-"),
        homeId: "h1",
        homeAnchor: { x: 0.5, y: Number.POSITIVE_INFINITY, width: 0.1, height: 0.1, rotationDeg: 0 }
      })
    ).toThrow(/finite/);
  });
});
