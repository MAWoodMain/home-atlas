# Home Atlas — Design Document

**Date:** 2026-12-19  
**Project:** Home Atlas (`https://github.com/MAWoodMain/home-atlas`)  
**Target Environment:** Home Assistant OS (Supervisor Add-on on Raspberry Pi) + Local Dev  

---

## 1. Intent & Why

Homeowners accumulate dozens of everyday details that are easy to forget and scattered across memory, chats, and scraps of paper: neighbours' names, kids/pets, contact notes, shared boundary/bin arrangements, stopcock and fuse-box locations, boiler/appliance manuals, bin collection schedules, and utility usage (electricity, gas, water).

**Home Atlas** is a personal, spatially organised hub for a home and its surrounding street/neighbourhood built around two core ideas:

1. **Spatial semantic zoom ("peeling back layers"):** One continuous zoomable canvas where zooming out shows the street and neighbour context, and zooming into the home smoothly fades the roof away to reveal the **Upper Floor** (with a floor switcher to step down to Ground Floor / Loft), automatically shifting the contextual information panel to match the active scale.
2. **Agent-first, machine-readable storage:** Every record lives in plain, schema-validated files (JSON + Markdown + SVG/PNG assets) so AI agents can read, query, validate, and extend the knowledge base alongside edits made in the browser—with zero proprietary database lock-in.

Running inside **Home Assistant Supervisor** on a Raspberry Pi gives private phone/desktop access via Home Assistant Ingress (no separate auth system) and a zero-token bridge to live Home Assistant entities as the hub grows to track bin schedules, electricity, gas, water, and future domains.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals (v1)
- **Strict public-code / private-data split:** The public GitHub repository (`MAWoodMain/home-atlas`) contains **only** generic engine code, HA Add-on packaging, GitHub Actions CI, JSON Schemas, tests, and a fictional anonymized demo data pack (`demo-data/`, *14 Oakwood Close*). Zero personal addresses, real maps, neighbour info, or private URLs ever enter the public repo.
- **Generic, data-driven spatial model:** Street imagery, house footprints, exterior plots, and multi-storey floor plans are 100% driven by a pluggable **Data Pack** directory (`manifest.json`, `layers/`, `entities/`, `notes/`, `assets/`). Zero location or floor-plan geometry is hardcoded.
- **Smooth semantic zoom & roof-peel UX:**
  - Responsive pan & zoom (mouse wheel toward cursor, click-drag, mobile 2-finger pinch-zoom, and quick zoom pills: `Street` / `Home`).
  - Switchable pixel-aligned base variants on the street layer (e.g., **Satellite** ↔ **Map** view with zero pixel shift).
  - Zooming into the home footprint past a configured zoom threshold smoothly cross-fades the roof away to reveal the **Upper Floor** aligned 1:1 over the house footprint, reveals a compact **Floor Switcher** (`Roof / Upper / Ground / Loft`), and automatically switches the contextual panel from *Street & Neighbours* → *Property Exterior* → *Floor & Rooms*.
- **Two-way editing (Browser UI + AI Agents):**
  - Instant search (`Ctrl/Cmd+K`) across houses, neighbours, rooms, utilities, tags, and Markdown notes.
  - Edit entity fields, tags, and Markdown notes directly in the browser (phone & desktop), writing atomically back to plain JSON/Markdown files on disk.
  - Drag/nudge entity `(x, y)` pins and calibrate child floor-plan anchors (`x, y, width, height, rotationDeg`) in Edit Mode so dropping in real floor plans later is effortless.
  - Live reload via file watcher + SSE when an AI agent edits files on disk (with a non-destructive reload prompt if the browser has unsaved form edits).
- **Extensible domain model + Home Assistant live bridge:**
  - Modular collections declared in `manifest.json` (`houses`, `rooms`, `utilities`, `schedules`, `local`, plus any future custom collection added later with zero code changes).
  - Any entity can optionally bind live Home Assistant `entity_id`s (`haEntities`), fetched server-side via `SUPERVISOR_TOKEN` (`http://supervisor/core/api`) and degrading gracefully when running locally without HA.
- **Rapid Raspberry Pi HA Supervisor deployment:**
  - Native HA Add-on Repository layout (`repository.yaml` + `home-atlas/config.yaml`) backed by **GitHub Actions multi-arch prebuilt images** published to `ghcr.io/mawoodmain/home-atlas-{arch}` (`aarch64`, `armv7`, `amd64`) for fast Pi installs without on-Pi compilation.
  - Served cleanly via **HA Ingress** (`ingress: true`, strictly relative `./` paths) with persistent private data mounted at `/homeassistant/home-atlas` (automatically included in Home Assistant backups).
- **Pre-seeded private local data pack:** Seed a separate local private data pack (`../home-atlas-data`, completely outside the public repo) using the verified street capture assets, measured home roof anchor box/rotation, placeholder Upper & Ground floor SVG templates, and starter `schedules`/`utilities` stubs so roof-peel works immediately on Day 1.

### Non-Goals (v1)
- Replacing Home Assistant Lovelace dashboards or controlling devices (HA entity bindings in v1 are read-only contextual displays).
- Interactive vector CAD / room polygon drawing or in-browser binary image/SVG file uploads (v1 supports point pins + read-only polygon rendering if supplied in JSON; images/SVGs are added directly to `<data_dir>/assets/` via Samba/SSH/git/agent; uploads & polygon drawing deferred to v2).
- Pure static GitHub Pages demo bundler (deferred to v2; `demo-data/` runs immediately locally via `npm run dev` or Docker).
- External map tile servers at runtime (100% local/LAN assets).

### Anti-Goals (Failure Conditions)
- **Any privacy leak in the public repo:** Any real address, postcode, coordinates, real imagery, neighbour details, or private domain committed to `MAWoodMain/home-atlas`.
- **Opaque storage:** Storing knowledge only in SQLite/IndexedDB instead of clean, diffable JSON & Markdown files.
- **Broken HA Ingress routing:** Hardcoded root-relative `/api/...` or `/assets/...` URLs that break under `/api/hassio_ingress/<token>/`.
- **Heavy Pi footprint:** Bloated container image or laggy pan/zoom in the mobile HA Companion app.

---

## 3. Approaches Considered

| Approach | Summary | Trade-offs | Verdict |
| :--- | :--- | :--- | :--- |
| **A. Companion Web App + HA Supervisor Add-on (Prebuilt GHCR Images)** | Vite/React/TypeScript SPA + lightweight Node API server packaged as a multi-arch HA Supervisor Add-on (`ghcr.io/mawoodmain/home-atlas-{arch}`), mounting a private data pack folder. | Runs one lightweight container (~50 MB RAM) inside Supervisor; enables true two-way browser + AI-agent plain-file editing, zero-token `SUPERVISOR_TOKEN` HA bridge, strict public/private repo split, and 5-second Pi updates. | **Selected** |
| **B. Pure HA Custom Panel (HACS / `/config/www/`)** | Static frontend inside HA sidebar talking directly to HA WebSocket. | No extra container, but cannot write back to plain JSON/Markdown files in `/config` without also writing and maintaining a custom Python HA integration. | Rejected |
| **C. Pure Static Web App** | Hosted privately behind Tailscale/Cloudflare Access using git or browser File System Access. | Simplest hosting, but poor mobile editing (no File System Access on iOS) and awkward CORS/auth wiring to live HA sensors. | Rejected |

---

## 4. Architecture & Generic Data Pack Design

### 4.1 Repository & Private Data Separation

1. **Public Code Repository** (`.` → `https://github.com/MAWoodMain/home-atlas`):
   Putting the application workspaces inside `home-atlas/` ensures the HA Supervisor Add-on build context is self-contained for both **GHCR multi-arch CI builds** and **local fallback builds**:
   ```text
   home-atlas/                           # Git repo root
   ├── repository.yaml                   # HA Supervisor Add-on Repository metadata
   ├── .github/workflows/
   │   ├── ci.yml                        # Typecheck, Vitest, schema check, privacy check
   │   └── release-addon.yml             # Multi-arch Docker Buildx -> ghcr.io/mawoodmain/home-atlas-{arch}
   ├── docs/superpowers/specs/
   │   └── 2026-12-19-home-atlas-design.md  # Generic, zero-PII design spec
   └── home-atlas/                       # HA Supervisor Add-on directory (Docker build context)
       ├── config.yaml                   # HA Add-on config (Ingress, GHCR image, arch, map, options)
       ├── Dockerfile                    # Lightweight multi-stage Node 22 Alpine build
       ├── run.sh                        # Entrypoint reading /data/options.json
       ├── DOCS.md                       # Supervisor add-on setup & private data pack guide
       ├── package.json                  # npm workspaces root
       ├── packages/
       │   ├── shared/                   # TypeScript types, JSON Schemas, zoom/roof-peel math
       │   ├── server/                   # Express API, Ajv validator, atomic store, SSE watcher, HA proxy
       │   └── web/                      # Vite + React 19 + TypeScript spatial canvas & inspector UI
       ├── demo-data/                    # Fictional anonymized data pack ("14 Oakwood Close", postcode XX00 0XX)
       └── scripts/
           ├── validate-data-pack.mjs    # Validates any data pack against schemas + checks asset links
           ├── check-privacy.mjs         # Two-tier PII leak guard (generic CI + optional local private cross-check)
           └── seed-from-capture.mjs     # Generic CLI converter for seeding an external private data pack
   ```

2. **Private Real Data Pack** (`../home-atlas-data` locally; synced to `/homeassistant/home-atlas` on Raspberry Pi — **never inside the public repo**):
   ```text
   home-atlas-data/
   ├── AGENTS.md                         # AI agent editing rules, schema summary & examples
   ├── manifest.json                     # Site title, layer tree, roof-peel thresholds, collections
   ├── assets/                           # Clean satellite/map PNGs, floor-plan SVGs/PNGs, reference photos
   ├── layers/                           # street.json, floor-upper.json, floor-ground.json, etc.
   ├── entities/                         # houses.json, rooms.json, utilities.json, schedules.json, local.json
   └── notes/                            # Markdown notes linked by entity (e.g. house-home.md, bins.md)
   ```

### 4.2 Generic Nested Spatial & Roof-Peel Model

Every visual level is declared in `layers/<layerId>.json` and wired together in `manifest.json`:

- **Base Layer (e.g., `street`):**
  - Logical coordinate space `{ width, height, scalePxPerMeter }` with normalized `0..1` coordinates for all pins and child anchors.
  - One or more pixel-aligned **imagery variants** (`variants: [{ id: "satellite", label: "Satellite", asset: "assets/street-satellite.png" }, { id: "map", label: "Map", asset: "assets/street-map.png" }]`) toggleable in place with zero layout shift.
- **Anchored Child Layers (e.g., `floor-upper`, `floor-ground`, `floor-loft`):**
  - Declares `parentLayerId` (`"street"`), `parentEntityId`, `levelGroup: "interior"`, `floorOrder` (`1` = Upper, `0` = Ground, `2` = Loft), `defaultOnZoomIn: true` on Upper Floor, and a normalized rotated bounding box inside the parent:
    ```json
    "anchor": { "x": 0.452, "y": 0.726, "width": 0.095, "height": 0.072, "rotationDeg": 17.5 }
    ```
  - References a clean SVG or PNG floor-plan asset (`assets/floor-upper.svg`).
- **Continuous Semantic Zoom & Roof Peel:**
  - `manifest.json` sets `zoomTransitions: { peelStartScale: 2.8, peelFullScale: 4.2 }`.
  - When zooming into the home anchor box past `peelStartScale`, a footprint mask smoothly cross-fades the roof out (`1 → 0`) while fading the active interior floor (`Upper Floor` by default) in (`0 → 1`) aligned 1:1 over the roof footprint and rotation.
  - Once peeled, a compact **Floor Switcher** (`Roof | Upper | Ground | Loft`) appears so the user can move between floors without losing pan/zoom, and the **Contextual Panel** automatically switches from *Street & Neighbours* → *Active Floor & Rooms*.
  - Zooming back out reverses the cross-fade and returns the panel to Street context.

### 4.3 Agent-Compatible Extensible Data & Domain Contract

- **Collections (`manifest.json` → `collections`):**
  Each collection defines `id`, `label`, `icon`, `layerScope`, `file`, and optional `fieldSchema` (field key, label, input type) so new domains automatically render cleanly in navigation, search, and the inspector/editor without code changes.
  - Starter collections: `houses` (street & neighbours), `rooms` (floor rooms & key fixtures like boiler/stopcock/fuse box), `utilities` (electricity, gas, water, broadband + meter pins + optional HA entity bindings), `schedules` (bin collection days + optional HA calendar/sensor bindings), and `local` (GP, schools, buses, tradespeople, walks).
- **Universal Entity Schema (`entities/<collection>.json`):**
  Every entity supports `id`, `collection`, `title`, `shortLabel`, `isHome?`, `layerId`, `position?` (`{ x, y }` normalized `0..1`), `polygon?` (optional read-only array of `{ x, y }` points), `category`, `tags`, `fields` (extensible key-value map), `haEntities?` (`[{ entityId, label, unitOverride? }]`), `noteFile?` (relative path under `notes/`), and `updatedAt`.
- **Safe Concurrent Editing (Browser + AI Agent):**
  - Every write validates against JSON Schema (`ajv`) before writing atomically (write temp file + `fs.rename`) with canonical 2-space formatted JSON for clean git diffs.
  - `fs.watch` pushes a lightweight SSE event (`./api/events`) whenever an external agent modifies files on disk; browsers auto-refresh cleanly (or display a non-destructive *"Updated on disk — Reload"* banner if a form is currently dirty).

### 4.4 Backend API & Home Assistant Supervisor Integration

All frontend requests use strictly relative paths (`./api/...`) so HA Ingress sub-path proxying works with zero configuration:
- `GET ./api/bootstrap` — returns `manifest`, `layers`, `entities` by collection, capabilities (`writable`, `haConnected`), and any non-fatal schema warnings.
- `GET ./api/assets/*` — serves static assets from `<DATA_DIR>/assets/` with strict path-traversal guard.
- `POST ./api/entities/:collection`, `PUT ./api/entities/:collection/:id`, `DELETE ./api/entities/:collection/:id` — schema-validated atomic entity CRUD (supports pin drag/nudge updates).
- `PUT ./api/layers/:id` — updates layer anchor calibration (`x, y, width, height, rotationDeg`) in Edit Mode.
- `GET ./api/notes/:name`, `PUT ./api/notes/:name` — reads/writes Markdown notes in `<DATA_DIR>/notes/` (safe filename regex).
- `GET ./api/ha/states?ids=...` — proxies read-only state/attributes from `http://supervisor/core/api/states/<id>` using `SUPERVISOR_TOKEN` (or optional local dev `HA_URL` + `HA_TOKEN` env vars; degrades cleanly when offline).
- `GET ./api/events` — SSE stream for live reload on agent disk edits.

**HA Supervisor Add-on (`home-atlas/config.yaml`):**
- `name: Home Atlas`, `slug: home_atlas`
- `image: ghcr.io/mawoodmain/home-atlas-{arch}`
- `arch: [aarch64, armv7, amd64]`
- `ingress: true`, `ingress_port: 8099`, `panel_icon: mdi:home-map-marker`, `panel_title: Home Atlas`
- `homeassistant_api: true`
- `map: ["homeassistant_config:rw"]`
- `options: { data_dir: "/homeassistant/home-atlas", seed_demo_if_empty: true }`

### 4.5 Privacy Verification (`scripts/check-privacy.mjs`)

Runs in two modes without storing any real PII inside the public repository:
1. **Public CI mode (default):** Enforces a strict allowlist of files under `demo-data/assets/`, rejects UK postcode patterns outside the explicit demo placeholder (`XX00 0XX`), rejects raw real-world lat/lon literals, and blocks accidental inclusion of private data folders or `.env` files.
2. **Local cross-check mode (`PRIVATE_DATA_DIR=../home-atlas-data`):** Dynamically reads real street names, postcodes, resident names, and asset SHA-256 hashes from the external private data pack and fails if **any** match appears anywhere in the public repo.

---

## 5. Summary of Calls Made (For Your Review)

### Your Decisions
- **Name:** Home Atlas
- **Hosting:** Approach A — Home Assistant Supervisor Add-on on Raspberry Pi (`Ingress`), with GitHub Actions prebuilt multi-arch `ghcr.io` images under `https://github.com/MAWoodMain` (`ghcr.io/mawoodmain/home-atlas-{arch}`).
- **Privacy & Storage:** Strict public-code / private-data split; machine-readable files for agentic use; extensible to bins, energy, gas, water, and future topics.
- **Signature UX:** Semantic zoom from street into house where roof peels away to reveal the upper floor (and other floors) with shifting context.

### Our Calls (Please Flag Anything You'd Like Changed)
- **Local paths:** Public repo at `.`, private real data pack at `../home-atlas-data` (and `/homeassistant/home-atlas` on the Pi).
- **App source inside `home-atlas/` subfolder:** Keeps the HA Supervisor add-on build context self-contained so both GHCR multi-arch builds and local fallback builds work cleanly.
- **Tech stack:** TypeScript `npm` workspaces, **Vite + React 19** frontend, **Node 22 + Express** lightweight backend (~50 MB RAM), **Ajv** JSON Schema validation, **Vitest** test suite.
- **v1 edit scope:** Full entity/note CRUD + entity pin dragging + child floor-plan anchor calibration (`x, y, width, height, rotationDeg`) in Edit Mode; interactive room polygon drawing, in-browser binary image uploads, and static GitHub Pages demo bundling deferred to v2.
- **Privacy-clean design doc:** All real address/coordinate details are kept strictly out of this spec so it can safely live inside the public repo; real street seeding happens locally via a generic CLI script pointing to the separate private folder.

---

## 6. Left to the Builder

- Visual design system (colour palette, typography, dark/light theme tokens, icons, transition easing curves).
- React component decomposition and client state management.
- Fictional SVG artwork for `demo-data/` (*14 Oakwood Close*) and clean editable starter SVG floor-plan templates for the private pack.
- Exact GitHub Actions tagging/versioning convention for GHCR add-on releases.
