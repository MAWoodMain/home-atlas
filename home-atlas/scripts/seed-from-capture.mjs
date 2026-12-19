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

function renderWindowCutout(side, offset, length) {
  if (side === "west") {
    return [
      `  <rect x="2" y="${offset}" width="12" height="${length}" fill="#f8fafc"/>`,
      `  <rect x="5" y="${offset + 2}" width="6" height="${length - 4}" fill="#bae6fd" stroke="#475569" stroke-width="1"/>`,
      `  <line x1="2" y1="${offset + length / 2}" x2="14" y2="${offset + length / 2}" stroke="#475569" stroke-width="1.2"/>`
    ].join("\n");
  }
  if (side === "east") {
    return [
      `  <rect x="786" y="${offset}" width="12" height="${length}" fill="#f8fafc"/>`,
      `  <rect x="789" y="${offset + 2}" width="6" height="${length - 4}" fill="#bae6fd" stroke="#475569" stroke-width="1"/>`,
      `  <line x1="786" y1="${offset + length / 2}" x2="798" y2="${offset + length / 2}" stroke="#475569" stroke-width="1.2"/>`
    ].join("\n");
  }
  return [
    `  <rect x="${offset}" y="586" width="${length}" height="12" fill="#f8fafc"/>`,
    `  <rect x="${offset + 2}" y="589" width="${length - 4}" height="6" fill="#bae6fd" stroke="#475569" stroke-width="1"/>`,
    `  <line x1="${offset + length / 2}" y1="586" x2="${offset + length / 2}" y2="598" stroke="#475569" stroke-width="1.2"/>`
  ].join("\n");
}

function renderStaircaseTreads(x, y, width, height, steps, direction) {
  const stepWidth = width / steps;
  const treads = Array.from({ length: steps }, (_, i) => {
    const sx = x + i * stepWidth;
    return `    <rect x="${sx.toFixed(1)}" y="${y}" width="${stepWidth.toFixed(1)}" height="${height}"/>`;
  }).join("\n");
  const midY = y + height / 2;
  const arrowStartX = direction === "up" ? x + 14 : x + width - 14;
  const arrowEndX = direction === "up" ? x + width - 14 : x + 14;
  const headDx = direction === "up" ? -8 : 8;
  return `  <g stroke="#94a3b8" stroke-width="1.2" fill="#ede6da">
${treads}
  </g>
  <line x1="${arrowStartX}" y1="${midY}" x2="${arrowEndX}" y2="${midY}" stroke="#64748b" stroke-width="1.8"/>
  <polyline points="${arrowEndX + headDx},${midY - 6} ${arrowEndX},${midY} ${arrowEndX + headDx},${midY + 6}" fill="none" stroke="#64748b" stroke-width="1.8"/>`;
}

function generateFloorSvg(floorKey, floorTitle) {
  const isUpper = floorKey === "upper";

  const roomContent = isUpper
    ? `  <!-- Room fills -->
  <rect x="16" y="22" width="414" height="288" fill="#f5f1e8"/>
  <rect x="430" y="22" width="354" height="288" fill="#f3efe6"/>
  <rect x="16" y="310" width="464" height="274" fill="#f5efe6"/>
  <rect x="480" y="310" width="304" height="274" fill="#e6eef3"/>

  <!-- Subtle architectural floor textures -->
  <g stroke="#d6cfc2" stroke-width="0.7" opacity="0.45">
    <line x1="16" y1="365" x2="480" y2="365"/>
    <line x1="16" y1="420" x2="480" y2="420"/>
    <line x1="16" y1="475" x2="480" y2="475"/>
    <line x1="16" y1="530" x2="480" y2="530"/>
  </g>
  <g stroke="#c7d5df" stroke-width="0.7" opacity="0.5">
    <line x1="480" y1="365" x2="784" y2="365"/>
    <line x1="480" y1="420" x2="784" y2="420"/>
    <line x1="480" y1="475" x2="784" y2="475"/>
    <line x1="480" y1="530" x2="784" y2="530"/>
    <line x1="556" y1="310" x2="556" y2="584"/>
    <line x1="632" y1="310" x2="632" y2="584"/>
    <line x1="708" y1="310" x2="708" y2="584"/>
  </g>

  <!-- Subtle bedroom & bath fixtures -->
  <rect x="52" y="56" width="136" height="156" rx="5" fill="#ebe5d8" stroke="#b5ada0" stroke-width="1.5"/>
  <rect x="66" y="68" width="48" height="30" rx="3" fill="#ffffff" stroke="#b5ada0" stroke-width="1.2"/>
  <rect x="126" y="68" width="48" height="30" rx="3" fill="#ffffff" stroke="#b5ada0" stroke-width="1.2"/>
  <rect x="344" y="34" width="74" height="140" fill="#ece6da" stroke="#b5ada0" stroke-width="1.4"/>

  <rect x="602" y="56" width="124" height="150" rx="5" fill="#e9e3d6" stroke="#b5ada0" stroke-width="1.5"/>
  <rect x="634" y="68" width="60" height="28" rx="3" fill="#ffffff" stroke="#b5ada0" stroke-width="1.2"/>
  <rect x="442" y="34" width="68" height="115" fill="#ece6da" stroke="#b5ada0" stroke-width="1.4"/>

  <rect x="44" y="458" width="150" height="58" rx="3" fill="#ebe2d3" stroke="#b0a592" stroke-width="1.5"/>
  <circle cx="119" cy="426" r="18" fill="#ebe2d3" stroke="#b0a592" stroke-width="1.4"/>

${renderStaircaseTreads(225, 324, 185, 76, 9, "down")}

  <rect x="596" y="484" width="166" height="74" rx="12" fill="#ffffff" stroke="#648c9c" stroke-width="1.6"/>
  <rect x="610" y="496" width="138" height="50" rx="8" fill="#d9ebf0" stroke="#648c9c" stroke-width="1.1"/>
  <rect x="692" y="328" width="66" height="36" rx="4" fill="#ffffff" stroke="#648c9c" stroke-width="1.5"/>
  <ellipse cx="560" cy="348" rx="18" ry="24" fill="#ffffff" stroke="#648c9c" stroke-width="1.5"/>

  <!-- Interior partition walls -->
  <line x1="430" y1="22" x2="430" y2="310" stroke="#334155" stroke-width="7"/>
  <line x1="16" y1="310" x2="784" y2="310" stroke="#334155" stroke-width="7"/>
  <line x1="480" y1="310" x2="480" y2="584" stroke="#334155" stroke-width="7"/>

  <!-- Doorways & swing arcs -->
  <rect x="358" y="305" width="46" height="10" fill="#f5efe6"/>
  <line x1="358" y1="310" x2="358" y2="264" stroke="#64748b" stroke-width="1.6"/>
  <path d="M 358 264 A 46 46 0 0 1 404 310" fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="4 3"/>

  <rect x="454" y="305" width="46" height="10" fill="#f5efe6"/>
  <line x1="500" y1="310" x2="500" y2="264" stroke="#64748b" stroke-width="1.6"/>
  <path d="M 500 264 A 46 46 0 0 0 454 310" fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="4 3"/>

  <rect x="475" y="352" width="10" height="44" fill="#e6eef3"/>
  <line x1="480" y1="352" x2="524" y2="352" stroke="#64748b" stroke-width="1.6"/>
  <path d="M 524 352 A 44 44 0 0 1 480 396" fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="4 3"/>

  <!-- Muted architectural room labels (kept clear of pin centers) -->
  <g font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="650" letter-spacing="0.05em" fill="#64748b">
    <text x="34" y="294">MAIN BEDROOM</text>
    <text x="448" y="294">BEDROOM 2</text>
    <text x="34" y="566">LANDING / STUDY</text>
    <text x="498" y="566">BATHROOM</text>
  </g>`
    : `  <!-- Room fills -->
  <rect x="16" y="22" width="434" height="288" fill="#f5efe6"/>
  <rect x="16" y="310" width="434" height="274" fill="#f2ebe0"/>
  <rect x="450" y="22" width="334" height="233" fill="#e7edf2"/>
  <rect x="450" y="255" width="334" height="329" fill="#eef1f4"/>

  <!-- Subtle architectural floor textures -->
  <g stroke="#d6cbb9" stroke-width="0.7" opacity="0.45">
    <line x1="16" y1="80" x2="450" y2="80"/>
    <line x1="16" y1="140" x2="450" y2="140"/>
    <line x1="16" y1="200" x2="450" y2="200"/>
    <line x1="16" y1="260" x2="450" y2="260"/>
    <line x1="16" y1="370" x2="450" y2="370"/>
    <line x1="16" y1="430" x2="450" y2="430"/>
    <line x1="16" y1="490" x2="450" y2="490"/>
    <line x1="16" y1="545" x2="450" y2="545"/>
  </g>
  <g stroke="#cbd5e1" stroke-width="0.7" opacity="0.55">
    <line x1="450" y1="315" x2="784" y2="315"/>
    <line x1="450" y1="375" x2="784" y2="375"/>
    <line x1="450" y1="435" x2="784" y2="435"/>
    <line x1="450" y1="495" x2="784" y2="495"/>
    <line x1="533" y1="255" x2="533" y2="584"/>
    <line x1="617" y1="255" x2="617" y2="584"/>
    <line x1="700" y1="255" x2="700" y2="584"/>
  </g>

  <!-- Subtle furniture & appliance outlines -->
  <rect x="44" y="64" width="64" height="168" rx="5" fill="#e9e0d2" stroke="#b0a492" stroke-width="1.5"/>
  <rect x="148" y="106" width="90" height="72" rx="5" fill="#efe8dc" stroke="#b0a492" stroke-width="1.4"/>
  <rect x="275" y="42" width="128" height="40" rx="3" fill="#e9e0d2" stroke="#b0a492" stroke-width="1.4"/>

${renderStaircaseTreads(225, 324, 185, 76, 9, "up")}

  <rect x="706" y="40" width="60" height="52" rx="3" fill="#dce4ec" stroke="#64748b" stroke-width="1.5"/>
  <rect x="470" y="54" width="54" height="50" rx="3" fill="#e2e8f0" stroke="#64748b" stroke-width="1.3"/>
  <path d="M 470 568 L 768 568 L 768 524 L 516 524 L 516 320 L 470 320 Z" fill="#e2e7ec" stroke="#94a3b8" stroke-width="1.4"/>
  <rect x="572" y="366" width="124" height="84" rx="4" fill="#e8edf1" stroke="#94a3b8" stroke-width="1.4"/>

  <!-- Interior partition walls -->
  <line x1="16" y1="310" x2="450" y2="310" stroke="#334155" stroke-width="7"/>
  <line x1="450" y1="22" x2="450" y2="584" stroke="#334155" stroke-width="7"/>
  <line x1="450" y1="255" x2="784" y2="255" stroke="#334155" stroke-width="7"/>

  <!-- Interior doorways & swing arcs -->
  <rect x="135" y="305" width="46" height="10" fill="#f2ebe0"/>
  <line x1="135" y1="310" x2="135" y2="264" stroke="#64748b" stroke-width="1.6"/>
  <path d="M 135 264 A 46 46 0 0 1 181 310" fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="4 3"/>

  <rect x="445" y="365" width="10" height="46" fill="#eef1f4"/>
  <line x1="450" y1="411" x2="496" y2="411" stroke="#64748b" stroke-width="1.6"/>
  <path d="M 496 411 A 46 46 0 0 0 450 365" fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="4 3"/>

  <rect x="530" y="250" width="44" height="10" fill="#e7edf2"/>
  <line x1="530" y1="255" x2="530" y2="211" stroke="#64748b" stroke-width="1.6"/>
  <path d="M 530 211 A 44 44 0 0 1 574 255" fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="4 3"/>

  <!-- Muted architectural room labels (kept clear of pin centers) -->
  <g font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="650" letter-spacing="0.05em" fill="#64748b">
    <text x="34" y="294">LIVING ROOM</text>
    <text x="34" y="566">HALLWAY &amp; ENTRY</text>
    <text x="468" y="44">UTILITY &amp; SERVICES</text>
    <text x="646" y="280">KITCHEN / DINING</text>
  </g>`;

  const wallOpenings = isUpper
    ? [
        renderWindowCutout("west", 104, 120),
        renderWindowCutout("west", 408, 108),
        renderWindowCutout("east", 104, 120),
        renderWindowCutout("east", 392, 102),
        renderWindowCutout("south", 118, 126),
        renderWindowCutout("south", 588, 98)
      ].join("\n")
    : [
        renderWindowCutout("west", 96, 134),
        renderWindowCutout("east", 92, 92),
        renderWindowCutout("south", 552, 126),
        // Front entrance door swing on west wall
        `  <rect x="2" y="424" width="12" height="66" fill="#f2ebe0"/>`,
        `  <rect x="4" y="424" width="8" height="66" fill="#b45309" opacity="0.25"/>`,
        `  <line x1="16" y1="490" x2="78" y2="490" stroke="#78350f" stroke-width="3"/>`,
        `  <path d="M 78 490 A 62 62 0 0 0 16 428" fill="none" stroke="#64748b" stroke-width="1.5" stroke-dasharray="4 3"/>`,
        // Rear patio glazed double doors on east wall
        `  <rect x="786" y="346" width="12" height="136" fill="#f8fafc"/>`,
        `  <rect x="789" y="348" width="6" height="64" fill="#bae6fd" stroke="#475569" stroke-width="1"/>`,
        `  <rect x="789" y="416" width="6" height="64" fill="#bae6fd" stroke="#475569" stroke-width="1"/>`,
        `  <line x1="784" y1="348" x2="726" y2="348" stroke="#64748b" stroke-width="1.8"/>`,
        `  <path d="M 726 348 A 58 58 0 0 0 784 406" fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="4 3"/>`,
        `  <line x1="784" y1="480" x2="726" y2="480" stroke="#64748b" stroke-width="1.8"/>`,
        `  <path d="M 726 480 A 58 58 0 0 1 784 422" fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="4 3"/>`
      ].join("\n");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600">
  <!-- Editable Starter Template: replace this architectural cutaway with your real ${escapeXml(floorTitle)} floor plan -->
${roomContent}

  <!-- Full-bleed masonry exterior walls (22px north party wall, 16px west/east/south walls) -->
  <rect x="0" y="0" width="800" height="22" fill="#1e293b"/>
  <rect x="0" y="0" width="16" height="600" fill="#1e293b"/>
  <rect x="784" y="0" width="16" height="600" fill="#1e293b"/>
  <rect x="0" y="584" width="800" height="16" fill="#1e293b"/>

  <!-- Exterior windows & doors -->
${wallOpenings}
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
    generateFloorSvg("upper", "Upper Floor")
  );

  writeText(
    path.join(assetsDir, "floor-ground.svg"),
    generateFloorSvg("ground", "Ground Floor")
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
        title: "Local Info",
        shortLabel: "Local Info",
        layerId: "street",
        category: "services",
        tags: ["local", "starter"],
        fields: {
          address: "TBC",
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
