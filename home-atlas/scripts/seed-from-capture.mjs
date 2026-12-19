import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { clampNormalized } from "@home-atlas/shared";
import { validateDataPack } from "./validate-data-pack.mjs";

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function writeText(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildStarterFloorSvg(floorTitle, zones) {
  const zoneRects = zones
    .map(
      (z) => `  <rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" fill="${z.fill}" stroke="#cbd5e1" stroke-width="2"/>
  <text x="${z.x + z.w / 2}" y="${z.y + z.h / 2 - 4}" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="700" fill="#1e293b">${escapeXml(z.label)}</text>
  <text x="${z.x + z.w / 2}" y="${z.y + z.h / 2 + 16}" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="12" fill="#64748b">${escapeXml(z.hint)}</text>`
    )
    .join("\n");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600">
  <!-- Editable Starter Template: replace this placeholder layout with your real ${escapeXml(floorTitle)} floor plan -->
  <rect width="800" height="600" fill="#f8fafc"/>
${zoneRects}
  <rect x="40" y="40" width="720" height="520" fill="none" stroke="#1e293b" stroke-width="10"/>
  <rect x="200" y="10" width="400" height="24" rx="4" fill="#e2e8f0"/>
  <text x="400" y="26" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="12" font-weight="600" fill="#334155">Editable Starter Template — ${escapeXml(floorTitle)}</text>
</svg>
`;
}

function parseAnchor(rawAnchor) {
  const anchor = typeof rawAnchor === "string" ? JSON.parse(rawAnchor) : rawAnchor;
  if (!anchor || typeof anchor !== "object" || Array.isArray(anchor)) {
    throw new Error("homeAnchor must be a JSON object");
  }
  const required = ["x", "y", "width", "height", "rotationDeg"];
  for (const key of required) {
    if (typeof anchor[key] !== "number" || !Number.isFinite(anchor[key])) {
      throw new Error(`homeAnchor.${key} must be a finite number`);
    }
  }
  if (anchor.width <= 0 || anchor.width > 1 || anchor.height <= 0 || anchor.height > 1) {
    throw new Error("homeAnchor.width and homeAnchor.height must be in (0, 1]");
  }
  const clampedPos = clampNormalized({ x: anchor.x, y: anchor.y });
  return {
    x: clampedPos.x,
    y: clampedPos.y,
    width: anchor.width,
    height: anchor.height,
    rotationDeg: anchor.rotationDeg
  };
}

function buildHouseTitle(house, isHome) {
  const label = String(house.label ?? house.id);
  const street = typeof house.street === "string" ? house.street : "";
  const base =
    street && !label.toLowerCase().includes(street.toLowerCase())
      ? `${label} ${street}`
      : label;
  return isHome ? `${base} (Home)` : base;
}

/**
 * Generate a complete, validated Home Atlas data pack from a street capture JSON and two PNG assets.
 */
export function seedFromCapture(options) {
  const {
    inputJsonPath,
    inputData,
    satPath,
    mapPath,
    outDir,
    homeId,
    homeAnchor: rawAnchor,
    title,
    subtitle
  } = options ?? {};

  if (!satPath || !fs.existsSync(satPath)) {
    throw new Error(`Satellite image does not exist: ${satPath}`);
  }
  if (!mapPath || !fs.existsSync(mapPath)) {
    throw new Error(`Map image does not exist: ${mapPath}`);
  }
  if (!outDir) {
    throw new Error("outDir is required");
  }
  if (!homeId) {
    throw new Error("homeId is required");
  }

  const capture =
    inputData ??
    (() => {
      if (!inputJsonPath || !fs.existsSync(inputJsonPath)) {
        throw new Error(`Input capture JSON does not exist: ${inputJsonPath}`);
      }
      return JSON.parse(fs.readFileSync(inputJsonPath, "utf8"));
    })();

  if (
    !Array.isArray(capture.base_image_size_px) ||
    capture.base_image_size_px.length !== 2 ||
    typeof capture.base_image_size_px[0] !== "number" ||
    typeof capture.base_image_size_px[1] !== "number" ||
    !Number.isFinite(capture.base_image_size_px[0]) ||
    !Number.isFinite(capture.base_image_size_px[1]) ||
    capture.base_image_size_px[0] <= 0 ||
    capture.base_image_size_px[1] <= 0
  ) {
    throw new Error("capture.base_image_size_px must be [width, height] with finite positive numbers");
  }

  if (!Array.isArray(capture.houses) || capture.houses.length === 0) {
    throw new Error("capture.houses must be a non-empty array");
  }

  const homeHouse = capture.houses.find((h) => h.id === homeId);
  if (!homeHouse) {
    throw new Error(`homeId "${homeId}" was not found in capture.houses`);
  }

  const homeAnchor = parseAnchor(rawAnchor);
  const resolvedOut = path.resolve(outDir);
  const nowIso = new Date().toISOString();

  const assetsDir = path.join(resolvedOut, "assets");
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.copyFileSync(satPath, path.join(assetsDir, "street-satellite.png"));
  fs.copyFileSync(mapPath, path.join(assetsDir, "street-map.png"));

  writeText(
    path.join(assetsDir, "floor-upper.svg"),
    buildStarterFloorSvg("Upper Floor", [
      { x: 40, y: 40, w: 360, h: 260, fill: "#eef2ff", label: "Main Bedroom", hint: "Starter zone — edit SVG" },
      { x: 400, y: 40, w: 360, h: 260, fill: "#f0fdf4", label: "Bedroom 2", hint: "Starter zone — edit SVG" },
      { x: 40, y: 300, w: 460, h: 260, fill: "#fefce8", label: "Landing / Study", hint: "Starter zone — edit SVG" },
      { x: 500, y: 300, w: 260, h: 260, fill: "#ecfeff", label: "Bathroom", hint: "Starter zone — edit SVG" }
    ])
  );

  writeText(
    path.join(assetsDir, "floor-ground.svg"),
    buildStarterFloorSvg("Ground Floor", [
      { x: 40, y: 40, w: 480, h: 250, fill: "#fff7ed", label: "Kitchen / Dining", hint: "Starter zone — edit SVG" },
      { x: 520, y: 40, w: 240, h: 250, fill: "#f1f5f9", label: "Utility & Services", hint: "Starter zone — edit SVG" },
      { x: 40, y: 290, w: 420, h: 270, fill: "#f0fdf4", label: "Living Area", hint: "Starter zone — edit SVG" },
      { x: 460, y: 290, w: 300, h: 270, fill: "#fefce8", label: "Hallway & Entry", hint: "Starter zone — edit SVG" }
    ])
  );

  const streetLabel = homeHouse.street || capture.area || "Street";
  const computedTitle = title || `${buildHouseTitle(homeHouse, false)} — Home Atlas`;
  const computedSubtitle =
    subtitle ||
    [homeHouse.street, capture.area, homeHouse.postcode].filter(Boolean).join(", ") ||
    "Home Atlas Data Pack";

  const manifest = {
    version: 1,
    title: computedTitle,
    subtitle: computedSubtitle,
    defaultLayerId: "street",
    homeEntityId: homeId,
    zoomTransitions: {
      peelStartScale: 2.8,
      peelFullScale: 4.2
    },
    layers: [
      "layers/street.json",
      "layers/floor-upper.json",
      "layers/floor-ground.json"
    ],
    collections: [
      {
        id: "houses",
        label: "Street & Neighbours",
        icon: "home",
        layerScope: "street",
        file: "entities/houses.json",
        fieldSchema: [
          { key: "houseNumber", "label": "House No.", "type": "text" },
          { key: "street", "label": "Street", "type": "text" },
          { key: "postcode", "label": "Postcode", "type": "text" },
          { key: "residents", "label": "Residents", "type": "text" },
          { key: "pets", "label": "Pets", "type": "text" },
          { key: "contact", "label": "Contact", "type": "text" },
          { key: "binArrangement", "label": "Bins & Access", "type": "text" }
        ]
      },
      {
        id: "rooms",
        label: "Rooms & Fixtures",
        icon: "door-open",
        layerScope: "interior",
        file: "entities/rooms.json",
        fieldSchema: [
          { key: "floor", label: "Floor", type: "text" },
          { key: "dimensions", label: "Dimensions", type: "text" },
          { key: "keyFixtures", label: "Key Fixtures", type: "text" }
        ]
      },
      {
        id: "utilities",
        label: "Utilities & Meters",
        icon: "zap",
        layerScope: "all",
        file: "entities/utilities.json",
        fieldSchema: [
          { key: "provider", label: "Provider", type: "text" },
          { key: "accountRef", label: "Account Ref", type: "text" },
          { key: "location", label: "Location", type: "text" },
          { key: "tariff", label: "Tariff", type: "text" }
        ]
      },
      {
        id: "schedules",
        label: "Bins & Schedules",
        icon: "calendar",
        layerScope: "street",
        file: "entities/schedules.json",
        fieldSchema: [
          { key: "cadence", label: "Cadence", type: "text" },
          { key: "collectionDay", label: "Collection Day", type: "text" },
          { key: "colour", label: "Bin Colour", type: "text" }
        ]
      },
      {
        id: "local",
        label: "Local Info",
        icon: "map-pin",
        layerScope: "street",
        file: "entities/local.json",
        fieldSchema: [
          { key: "address", label: "Address", type: "text" },
          { key: "phone", label: "Phone", type: "text" },
          { key: "hours", label: "Hours", type: "text" }
        ]
      }
    ]
  };
  writeJson(path.join(resolvedOut, "manifest.json"), manifest);

  const [imgWidth, imgHeight] = capture.base_image_size_px;
  const streetDimensions = {
    width: imgWidth,
    height: imgHeight
  };
  if (typeof capture.scale_px_per_meter === "number" && capture.scale_px_per_meter > 0) {
    streetDimensions.scalePxPerMeter = capture.scale_px_per_meter;
  }

  writeJson(path.join(resolvedOut, "layers", "street.json"), {
    id: "street",
    label: streetLabel,
    kind: "base",
    levelGroup: "exterior",
    dimensions: streetDimensions,
    defaultVariantId: "satellite",
    variants: [
      {
        id: "satellite",
        label: "Satellite",
        asset: "assets/street-satellite.png"
      },
      {
        id: "map",
        label: "Map",
        asset: "assets/street-map.png"
      }
    ]
  });

  writeJson(path.join(resolvedOut, "layers", "floor-upper.json"), {
    id: "floor-upper",
    label: "Upper Floor",
    shortLabel: "Upper",
    kind: "child",
    parentLayerId: "street",
    parentEntityId: homeId,
    levelGroup: "interior",
    floorOrder: 1,
    defaultOnZoomIn: true,
    dimensions: {
      width: 800,
      height: 600,
      scalePxPerMeter: 70
    },
    asset: "assets/floor-upper.svg",
    anchor: homeAnchor
  });

  writeJson(path.join(resolvedOut, "layers", "floor-ground.json"), {
    id: "floor-ground",
    label: "Ground Floor",
    shortLabel: "Ground",
    kind: "child",
    parentLayerId: "street",
    parentEntityId: homeId,
    levelGroup: "interior",
    floorOrder: 0,
    defaultOnZoomIn: false,
    dimensions: {
      width: 800,
      height: 600,
      scalePxPerMeter: 70
    },
    asset: "assets/floor-ground.svg",
    anchor: homeAnchor
  });

  const houseEntities = capture.houses.map((house) => {
    const isHome = house.id === homeId;
    if (
      typeof house.x_norm !== "number" ||
      !Number.isFinite(house.x_norm) ||
      typeof house.y_norm !== "number" ||
      !Number.isFinite(house.y_norm)
    ) {
      throw new Error(`House "${house.id}" must have finite x_norm and y_norm coordinates`);
    }
    const labelStr = String(house.label ?? house.id);
    const tags = Array.from(
      new Set(
        [
          isHome ? "home" : "neighbour",
          house.side,
          house.type,
          house.verified ? "verified" : null
        ].filter((t) => typeof t === "string" && t.length > 0)
      )
    );

    const fields = {
      houseNumber: labelStr,
      ...(house.street ? { street: String(house.street) } : {}),
      ...(house.postcode ? { postcode: String(house.postcode) } : {}),
      residents: "",
      pets: "",
      contact: "",
      binArrangement: ""
    };

    const entity = {
      id: String(house.id),
      collection: "houses",
      title: buildHouseTitle(house, isHome),
      shortLabel: isHome ? `${labelStr} (Home)` : labelStr,
      ...(isHome ? { isHome: true } : {}),
      layerId: "street",
      position: clampNormalized({ x: house.x_norm, y: house.y_norm }),
      category: house.category || (isHome ? "home" : "neighbour"),
      tags,
      fields,
      ...(isHome ? { noteFile: "notes/home.md" } : {}),
      updatedAt: nowIso
    };
    return entity;
  });

  writeJson(path.join(resolvedOut, "entities", "houses.json"), {
    collection: "houses",
    entities: houseEntities
  });

  writeJson(path.join(resolvedOut, "entities", "rooms.json"), {
    collection: "rooms",
    entities: [
      {
        id: "room-main-bedroom",
        collection: "rooms",
        title: "Main Bedroom",
        shortLabel: "Main Bed",
        layerId: "floor-upper",
        position: { x: 0.275, y: 0.28 },
        category: "bedroom",
        tags: ["upper-floor", "starter"],
        fields: {
          floor: "Upper Floor",
          dimensions: "TBC",
          keyFixtures: "Update room notes and position"
        },
        updatedAt: nowIso
      },
      {
        id: "room-utility",
        collection: "rooms",
        title: "Utility & Services",
        shortLabel: "Utility",
        layerId: "floor-ground",
        position: { x: 0.8, y: 0.27 },
        category: "utility",
        tags: ["ground-floor", "starter"],
        fields: {
          floor: "Ground Floor",
          dimensions: "TBC",
          keyFixtures: "Boiler, stopcock, consumer unit"
        },
        updatedAt: nowIso
      }
    ]
  });

  writeJson(path.join(resolvedOut, "entities", "utilities.json"), {
    collection: "utilities",
    entities: [
      {
        id: "util-electricity",
        collection: "utilities",
        title: "Electricity & Consumer Unit",
        shortLabel: "Elec",
        layerId: "floor-ground",
        position: { x: 0.84, y: 0.36 },
        category: "electricity",
        tags: ["meter", "fuse-box"],
        fields: {
          provider: "TBC",
          accountRef: "TBC",
          location: "Update meter & fuse box location",
          tariff: "TBC"
        },
        updatedAt: nowIso
      },
      {
        id: "util-gas",
        collection: "utilities",
        title: "Gas Boiler & Meter",
        shortLabel: "Gas",
        layerId: "floor-ground",
        position: { x: 0.74, y: 0.16 },
        category: "gas",
        tags: ["boiler", "meter"],
        fields: {
          provider: "TBC",
          accountRef: "TBC",
          location: "Update boiler & gas meter location",
          tariff: "TBC"
        },
        updatedAt: nowIso
      },
      {
        id: "util-water",
        collection: "utilities",
        title: "Mains Water & Stopcock",
        shortLabel: "Water",
        layerId: "floor-ground",
        position: { x: 0.68, y: 0.28 },
        category: "water",
        tags: ["stopcock", "water"],
        fields: {
          provider: "TBC",
          accountRef: "TBC",
          location: "Update internal stopcock location",
          tariff: "TBC"
        },
        updatedAt: nowIso
      },
      {
        id: "util-broadband",
        collection: "utilities",
        title: "Broadband & Router",
        shortLabel: "Broadband",
        layerId: "floor-ground",
        position: { x: 0.62, y: 0.72 },
        category: "internet",
        tags: ["router", "network"],
        fields: {
          provider: "TBC",
          accountRef: "TBC",
          location: "Update ONT / router location",
          tariff: "TBC"
        },
        updatedAt: nowIso
      }
    ]
  });

  writeJson(path.join(resolvedOut, "entities", "schedules.json"), {
    collection: "schedules",
    entities: [
      {
        id: "sched-bins-refuse",
        collection: "schedules",
        title: "General Refuse Collection",
        shortLabel: "Refuse Bin",
        layerId: "street",
        position: clampNormalized({
          x: homeAnchor.x - 0.02,
          y: homeAnchor.y - 0.04
        }),
        category: "bins",
        tags: ["bins", "refuse"],
        fields: {
          cadence: "TBC",
          collectionDay: "TBC",
          colour: "TBC"
        },
        noteFile: "notes/bins.md",
        updatedAt: nowIso
      },
      {
        id: "sched-bins-recycling",
        collection: "schedules",
        title: "Recycling Collection",
        shortLabel: "Recycling",
        layerId: "street",
        position: clampNormalized({
          x: homeAnchor.x + 0.02,
          y: homeAnchor.y - 0.04
        }),
        category: "bins",
        tags: ["bins", "recycling"],
        fields: {
          cadence: "TBC",
          collectionDay: "TBC",
          colour: "TBC"
        },
        noteFile: "notes/bins.md",
        updatedAt: nowIso
      },
      {
        id: "sched-bins-garden",
        collection: "schedules",
        title: "Garden Waste Collection",
        shortLabel: "Garden Bin",
        layerId: "street",
        category: "bins",
        tags: ["bins", "garden"],
        fields: {
          cadence: "TBC",
          collectionDay: "TBC",
          colour: "TBC"
        },
        noteFile: "notes/bins.md",
        updatedAt: nowIso
      }
    ]
  });

  writeJson(path.join(resolvedOut, "entities", "local.json"), {
    collection: "local",
    entities: [
      {
        id: "local-services",
        collection: "local",
        title: "Local Services & Contacts",
        shortLabel: "Local Services",
        layerId: "street",
        category: "services",
        tags: ["local", "starter"],
        fields: {
          address: "Update with local GP, school, or tradesperson details",
          phone: "TBC",
          hours: "TBC"
        },
        updatedAt: nowIso
      }
    ]
  });

  writeText(
    path.join(resolvedOut, "notes", "home.md"),
    `# Household Notes (${String(homeHouse.label ?? homeHouse.id)})\n\n- **Spare Keys:** Update with trusted neighbour details.\n- **Water Stopcock:** Record exact shutoff location and turn direction.\n- **Consumer Unit:** Record fuse box location and key circuit labels.\n- **Boiler & Gas Meter:** Record isolation valve location and service history.\n`
  );

  writeText(
    path.join(resolvedOut, "notes", "bins.md"),
    `# Bin Collection Notes\n\n- Update collection days and bin colours for each waste stream.\n- Check council bank holiday schedule adjustments.\n`
  );

  writeText(
    path.join(resolvedOut, "AGENTS.md"),
    `# Home Atlas Data Pack Guide (For AI Agents)\n\nThis directory is a private **Home Atlas Data Pack**. Never commit or copy this directory or its contents into the public repository.\n\n## Directory Structure\n\n- \`manifest.json\` — Top-level metadata, \`zoomTransitions\`, ordered \`layers\`, and \`collections\`.\n- \`layers/*.json\` — Base \`street.json\` plus interior child floor plans anchored to \`${homeId}\`.\n- \`entities/*.json\` — Structured entity records per collection (\`houses\`, \`rooms\`, \`utilities\`, \`schedules\`, \`local\`).\n- \`notes/*.md\` — UTF-8 Markdown notes referenced via \`noteFile\`.\n- \`assets/*\` — Local street PNGs and editable starter SVG floor plans.\n\n## Editing Rules\n\n1. Keep normalized coordinates in \`0..1\`.\n2. Preserve required entity fields (\`id\`, \`collection\`, \`title\`, \`shortLabel\`, \`layerId\`, \`category\`, \`tags\`, \`fields\`, \`updatedAt\`).\n3. Replace the starter SVG floor plans in \`assets/floor-upper.svg\` and \`assets/floor-ground.svg\` when you are ready.\n4. Validate after edits with \`npm run validate:data -- <path-to-this-dir>\`.\n`
  );

  const validation = validateDataPack(resolvedOut);
  if (!validation.valid) {
    throw new Error(`Seeded data pack failed validation:\n${validation.errors.join("\n")}`);
  }

  return {
    outDir: resolvedOut,
    validation
  };
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = argv[i + 1];
    if (!next) continue;
    switch (flag) {
      case "--input-json":
        args.inputJsonPath = next;
        i += 1;
        break;
      case "--sat":
        args.satPath = next;
        i += 1;
        break;
      case "--map":
        args.mapPath = next;
        i += 1;
        break;
      case "--out-dir":
        args.outDir = next;
        i += 1;
        break;
      case "--home-id":
        args.homeId = next;
        i += 1;
        break;
      case "--home-anchor":
        args.homeAnchor = next;
        i += 1;
        break;
      case "--title":
        args.title = next;
        i += 1;
        break;
      case "--subtitle":
        args.subtitle = next;
        i += 1;
        break;
      default:
        break;
    }
  }
  return args;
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
  try {
    const parsed = parseCliArgs(process.argv.slice(2));
    const result = seedFromCapture(parsed);
    console.log(
      `Seeded valid data pack at ${result.outDir} (${result.validation.summary.layers} layers, ${result.validation.summary.entities} entities).`
    );
    process.exit(0);
  } catch (err) {
    console.error(`Failed to seed data pack: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
