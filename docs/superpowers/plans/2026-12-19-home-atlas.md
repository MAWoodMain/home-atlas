# Home Atlas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (with fast models for focused implementation tasks and high-capability models for supervision, architecture checks, and code reviews). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build **Home Atlas**, a generic spatial home & neighbourhood web app packaged as a multi-arch Raspberry Pi Home Assistant Supervisor Add-on (`ghcr.io/mawoodmain/home-atlas-{arch}`), with strict public-code / private-data separation, smooth semantic zoom & roof-peel into multi-storey floor plans, two-way browser + AI-agent plain-file editing, and a pre-seeded local private data pack.

**Architecture:** TypeScript `npm` workspaces monorepo nested inside `home-atlas/` (self-contained HA Supervisor Add-on build context alongside root `repository.yaml` and GitHub Actions multi-arch CI). `@home-atlas/shared` owns schemas and pure coordinate/roof-peel math; `@home-atlas/server` serves an Express REST/SSE API over atomic JSON + Markdown files and proxies read-only HA states via `SUPERVISOR_TOKEN`; `@home-atlas/web` renders a responsive Vite + React 19 spatial canvas and contextual inspector using strictly relative `./` URLs for HA Ingress.

**Tech Stack:** Node.js 22 (ESM), TypeScript 5, npm workspaces, Vite 6, React 19, Express 5, Ajv (JSON Schema Draft 2020-12), Vitest, Testing Library, Docker Buildx (`aarch64`, `armv7`, `amd64`).

**Spec:** [home-atlas-design.md](../specs/2026-12-19-home-atlas-design.md) (copied to `./docs/superpowers/specs/2026-12-19-home-atlas-design.md` in Task 1).

## Global Constraints

- **Public repo path:** `.` (`https://github.com/MAWoodMain/home-atlas`). **Zero** real addresses, postcodes, coordinates, real imagery, neighbour names, or private HA domains anywhere in this repo.
- **Private data pack path:** `../home-atlas-data` (syncing to `/homeassistant/home-atlas` on Raspberry Pi) — strictly outside the public git repo.
- **HA Supervisor Add-on target:** `slug: home_atlas`, `image: ghcr.io/mawoodmain/home-atlas-{arch}`, `arch: [aarch64, armv7, amd64]`, `ingress: true`, `ingress_port: 8099`, `homeassistant_api: true`, `map: ["homeassistant_config:rw"]`.
- **Ingress-safe URLs:** Vite `base: './'` and strictly relative `./api/...` / `./api/assets/...` fetches — never hardcoded root `/api/...`.
- **Runtime:** Node 22+, lightweight Alpine container (~50 MB RAM), 100% local/LAN assets (zero external map/CDN fetches at runtime).
- **Storage:** Plain 2-space pretty-printed JSON + UTF-8 Markdown files validated by JSON Schema before atomic writes (temp file + `fs.rename`).

## Review Focus

1. **HA Ingress sub-path routing (`/api/hassio_ingress/<token>/`):** Any root-relative `/api` or `/assets` URL breaks in Home Assistant; all client fetches and built asset paths must remain strictly relative (`./`) — pinned in Task 5.
2. **Path traversal on assets & notes:** Crafted requests like `GET ./api/assets/../../etc/passwd` or `PUT ./api/notes/../manifest.json` must return HTTP `400`/`403` and never resolve outside `<DATA_DIR>/assets` or `<DATA_DIR>/notes` — pinned in Task 3.
3. **Atomic writes & dirty-form protection on agent edits:** Invalid schema writes must leave existing files intact; external disk edits by AI agents must broadcast SSE refresh events without silently discarding unsaved user edits in an open form — pinned in Task 3 & Task 6.
4. **Roof-peel focus gating:** Zooming past `peelStartScale` while looking at a neighbour's house (away from the Home anchor box) must NOT fade the roof or switch the context panel to interior floors — pinned in Task 2 & Task 5.
5. **Public repo privacy leak guard:** `check-privacy.mjs` must catch real UK postcodes (allowing only fictional `XX00 0XX`), real lat/lon literals, unexpected binary assets, and (with `PRIVATE_DATA_DIR`) any real street/postcode/resident string or asset SHA-256 hash from `../home-atlas-data` — pinned in Task 4 & Task 8.

---

## File Structure Overview

- Public repo root (`./`): `repository.yaml`, `.gitignore`, `README.md`, `.github/workflows/ci.yml`, `.github/workflows/release-addon.yml`, `docs/superpowers/specs/2026-12-19-home-atlas-design.md`, `docs/superpowers/plans/2026-12-19-home-atlas.md`
- Add-on / workspace root (`./home-atlas/`): `config.yaml`, `Dockerfile`, `run.sh`, `DOCS.md`, `package.json`, `tsconfig.base.json`, `vitest.config.ts`
- `home-atlas/packages/shared/src/`: `types.ts`, `schemas.ts`, `spatial.ts`, `index.ts`
- `home-atlas/packages/server/src/`: `store.ts`, `haClient.ts`, `watcher.ts`, `app.ts`, `index.ts`
- `home-atlas/packages/web/src/`: `api.ts`, `hooks/useAtlasData.ts`, `components/SpatialCanvas.tsx`, `components/FloorSwitcher.tsx`, `components/ContextPanel.tsx`, `components/EntityDetailEditor.tsx`, `components/SearchPalette.tsx`, `components/LayerCalibrator.tsx`, `components/HaSensorBadges.tsx`, `App.tsx`, `styles.css`
- `home-atlas/demo-data/`: `AGENTS.md`, `manifest.json`, `layers/`, `entities/`, `notes/`, `assets/` (*14 Oakwood Close*, `XX00 0XX`, clean generated SVGs)
- `home-atlas/scripts/`: `validate-data-pack.mjs`, `check-privacy.mjs`, `seed-from-capture.mjs`
- Private real data pack (`../home-atlas-data/`): seeded in Task 8, never committed to public repo.

---

### Task 1: Monorepo Scaffold, HA Add-on Packaging, CI & Fictional Demo Data Pack

**Files:**
- Create: `./repository.yaml`, `.gitignore`, `README.md`
- Create: `./.github/workflows/ci.yml`, `.github/workflows/release-addon.yml`
- Create: `./docs/superpowers/specs/2026-12-19-home-atlas-design.md`
- Create: `./home-atlas/config.yaml`, `Dockerfile`, `run.sh`, `DOCS.md`, `package.json`, `tsconfig.base.json`, `vitest.config.ts`
- Create: `./home-atlas/packages/{shared,server,web}/package.json` & `tsconfig.json`
- Create: `./home-atlas/demo-data/` (`AGENTS.md`, `manifest.json`, `layers/{street,floor-upper,floor-ground}.json`, `entities/{houses,rooms,utilities,schedules,local}.json`, `notes/{house-14,bins}.md`, `assets/{street-satellite,street-map,floor-upper,floor-ground}.svg`)
- Test: `home-atlas/tests/addon-config.test.ts`

**Interfaces:**
- Produces: Bootstrapped git repo, npm workspaces (`@home-atlas/shared`, `@home-atlas/server`, `@home-atlas/web`), valid HA Supervisor Add-on metadata (`repository.yaml`, `home-atlas/config.yaml`), multi-arch GHCR release workflow (`ghcr.io/mawoodmain/home-atlas-{arch}`), and complete fictional `demo-data/` pack (*14 Oakwood Close*, postcode `XX00 0XX`).

- [ ] **Step 1:** Initialize `.` git repository, copy the approved zero-PII design spec into `docs/superpowers/specs/2026-12-19-home-atlas-design.md`, and create root `repository.yaml`, `.gitignore`, and `README.md`.
- [ ] **Step 2:** Create `home-atlas/config.yaml` (`slug: home_atlas`, `image: ghcr.io/mawoodmain/home-atlas-{arch}`, `arch: [aarch64, armv7, amd64]`, `ingress: true`, `ingress_port: 8099`, `homeassistant_api: true`, `map: ["homeassistant_config:rw"]`, `options: { data_dir: "/homeassistant/home-atlas", seed_demo_if_empty: true }`), multi-stage Node 22 Alpine `Dockerfile`, executable `run.sh`, `DOCS.md`, and GitHub Actions workflows (`ci.yml` + `release-addon.yml` using `docker/build-push-action` for `linux/arm64`, `linux/arm/v7`, `linux/amd64`).
- [ ] **Step 3:** Create `home-atlas/package.json` workspaces, `tsconfig.base.json`, `vitest.config.ts`, minimal package skeletons for `shared`/`server`/`web`, and run `npm install`.
- [ ] **Step 4:** Create the fictional `demo-data/` pack (*14 Oakwood Close*, postcode `XX00 0XX`, 8 fictional street houses, clean vector `street-satellite.svg` and `street-map.svg` with pixel-aligned house footprints, `floor-upper.svg` and `floor-ground.svg` anchored to House 14, starter `rooms`, `utilities`, `schedules`, `local`, `notes/`, and `AGENTS.md`).
- [ ] **Step 5:** Write and run `home-atlas/tests/addon-config.test.ts` asserting `repository.yaml` and `home-atlas/config.yaml` contain required HA Supervisor keys (`ingress: true`, `homeassistant_api: true`, `ghcr.io/mawoodmain/home-atlas-{arch}`, `aarch64`, `armv7`, `amd64`) and all `demo-data/` JSON files parse cleanly.
- [ ] **Step 6:** Run `npm test` and commit (`chore: scaffold home-atlas monorepo, HA add-on packaging, CI, and demo data`).

---

### Task 2: `@home-atlas/shared` — Types, JSON Schemas (Ajv) & Semantic Zoom / Roof-Peel Math

**Files:**
- Create: `home-atlas/packages/shared/src/types.ts`
- Create: `home-atlas/packages/shared/src/schemas.ts`
- Create: `home-atlas/packages/shared/src/spatial.ts`
- Create: `home-atlas/packages/shared/src/index.ts`
- Test: `home-atlas/packages/shared/src/__tests__/schemas.test.ts`
- Test: `home-atlas/packages/shared/src/__tests__/spatial.test.ts`

**Interfaces:**
- Produces:
  - Types: `Manifest`, `ZoomTransitions`, `CollectionDefinition`, `FieldSchemaItem`, `LayerDefinition`, `LayerVariant`, `LayerAnchor`, `Entity`, `EntityPosition`, `HaEntityBinding`, `BootstrapPayload`, `HaStateSnapshot`, `ViewportState`, `RoofPeelResult`.
  - Functions:
    - `validateManifest(data: unknown): ValidationResult`
    - `validateLayer(data: unknown): ValidationResult`
    - `validateEntitiesFile(data: unknown): ValidationResult`
    - `computeRoofPeelState(viewport: ViewportState, canvasSize: { width: number; height: number }, homeAnchor: LayerAnchor, transitions: ZoomTransitions): RoofPeelResult`
    - `normalizedToPixel(pos: EntityPosition, size: { width: number; height: number }): { x: number; y: number }`
    - `pixelToNormalized(pt: { x: number; y: number }, size: { width: number; height: number }): EntityPosition`
    - `clampNormalized(pos: EntityPosition): EntityPosition`

- [ ] **Step 1 (TDD):** Write failing `schemas.test.ts` verifying valid `demo-data` manifest/layers/entities pass validation and missing required keys, invalid normalized coordinates (`<0` or `>1`), or malformed `haEntities` fail with clear error messages.
- [ ] **Step 2 (TDD):** Write failing `spatial.test.ts` covering:
  - `peelProgress === 0` below `peelStartScale`, smooth `0..1` interpolation between `peelStartScale` and `peelFullScale`, `peelProgress === 1` at/above `peelFullScale` when viewport center is on the home anchor.
  - **Review Focus #4:** `peelProgress === 0` and `isInteriorContext === false` even at `scale >= peelFullScale` when viewport center is focused on a distant neighbour outside the home proximity radius.
  - Coordinate round-trips and clamping.
- [ ] **Step 3:** Run `npm test -w @home-atlas/shared` to confirm both test suites fail.
- [ ] **Step 4:** Implement `types.ts`, `schemas.ts` (Ajv 2020-12 compiled validators), `spatial.ts`, and `index.ts`.
- [ ] **Step 5:** Run `npm test -w @home-atlas/shared && npm run build -w @home-atlas/shared` and verify all pass.
- [ ] **Step 6:** Commit (`feat(shared): add data-pack types, Ajv schemas, and roof-peel spatial math`).

---

### Task 3: `@home-atlas/server` — Atomic File Store, HA API Proxy, SSE Watcher & Express Server

**Files:**
- Create: `home-atlas/packages/server/src/store.ts`
- Create: `home-atlas/packages/server/src/haClient.ts`
- Create: `home-atlas/packages/server/src/watcher.ts`
- Create: `home-atlas/packages/server/src/app.ts`
- Create: `home-atlas/packages/server/src/index.ts`
- Test: `home-atlas/packages/server/src/__tests__/store.test.ts`
- Test: `home-atlas/packages/server/src/__tests__/app.test.ts`

**Interfaces:**
- Consumes: `@home-atlas/shared` (`Manifest`, `LayerDefinition`, `Entity`, `validateManifest`, `validateLayer`, `validateEntitiesFile`).
- Produces:
  - `DataPackStore` class (`bootstrap()`, `upsertEntity(collection, entity)`, `deleteEntity(collection, id)`, `updateLayerAnchor(layerId, anchor)`, `readNote(name)`, `writeNote(name, content)`, `resolveAssetPath(relPath)`, `seedDemoIfEmpty(demoDir)`).
  - `HomeAssistantClient` (`isConfigured()`, `fetchStates(entityIds: string[])`).
  - `DataPackWatcher` (`subscribe(listener)`, `close()`).
  - `createApp({ dataDir, webDistDir?, demoDataDir?, seedDemoIfEmpty?, haClient?, enableWatcher? })` returning `{ app, store, close }`.

- [ ] **Step 1 (TDD):** Write failing `store.test.ts` using temp copies of `demo-data/`:
  - Bootstrap loads manifest, layers, and all entity collections.
  - Atomic `upsertEntity` & `deleteEntity` write canonical 2-space JSON and update `updatedAt`.
  - **Review Focus #3:** Invalid entity write throws validation error and leaves existing JSON file on disk byte-for-byte unchanged.
  - **Review Focus #2:** `resolveAssetPath('../manifest.json')`, `resolveAssetPath('../../etc/passwd')`, and `readNote('../manifest.json')` reject with a safe path-error code.
  - `updateLayerAnchor` persists calibrated `{ x, y, width, height, rotationDeg }` cleanly.
  - `seedDemoIfEmpty` populates an empty dir without overwriting an already-populated dir.
- [ ] **Step 2 (TDD):** Write failing `app.test.ts` (using supertest / Node `fetch` against ephemeral port) covering all `./api/*` routes (`bootstrap`, `assets/*`, entity CRUD, `PUT /api/layers/:id`, notes GET/PUT, `GET /api/ha/states` with mocked HA + offline fallback, path-traversal HTTP 400/403, and SSE `/api/events` emitting a change event when a file in `dataDir` is edited externally).
- [ ] **Step 3:** Run `npm test -w @home-atlas/server` to confirm failures.
- [ ] **Step 4:** Implement `store.ts`, `haClient.ts`, `watcher.ts`, `app.ts`, and `index.ts` (reading `DATA_DIR`, `PORT` default `8099`, `SEED_DEMO_IF_EMPTY`, `SUPERVISOR_TOKEN`, optional `HA_URL`/`HA_TOKEN`).
- [ ] **Step 5:** Run `npm test -w @home-atlas/server && npm run build -w @home-atlas/server` and verify all pass.
- [ ] **Step 6:** Commit (`feat(server): add atomic file store, HA API proxy, SSE watcher, and Express API`).

---

### Task 4: CLI Scripts (`validate-data-pack.mjs`, `check-privacy.mjs`, `seed-from-capture.mjs`)

**Files:**
- Create: `home-atlas/scripts/validate-data-pack.mjs`
- Create: `home-atlas/scripts/check-privacy.mjs`
- Create: `home-atlas/scripts/seed-from-capture.mjs`
- Test: `home-atlas/tests/scripts.test.ts`

**Interfaces:**
- Consumes: `@home-atlas/shared` schema validators.
- Produces:
  - `npm run validate:data -- <dataDir>` (exits `0` if schemas + every referenced `asset`, `noteFile`, `layerId`, and `parentLayerId` are valid; non-zero with clear list of errors otherwise).
  - `npm run check:privacy` (CI generic check + optional `PRIVATE_DATA_DIR=<dir>` cross-check against real strings and asset SHA-256 hashes).
  - `node scripts/seed-from-capture.mjs --input-json <path> --sat <png> --map <png> --out-dir <dir> --home-id <id> --home-anchor <json> [--title <name>]` (generic pack builder with zero hardcoded personal details).

- [ ] **Step 1 (TDD):** Write failing `home-atlas/tests/scripts.test.ts` covering:
  - `validate-data-pack.mjs` passes on `demo-data/` and fails on a temp copy with a missing asset file or broken `noteFile`.
  - **Review Focus #5:** `check-privacy.mjs` passes on the clean public repo, fails on a temp fixture containing a real-format UK postcode (e.g. `"SW1A" + " 1AA"` constructed in the test) or real lat/lon literal, and in `PRIVATE_DATA_DIR` mode fails if any private street name, postcode, or binary asset hash appears in the scanned repo.
  - `seed-from-capture.mjs` builds a complete data pack from a synthetic capture JSON + two dummy PNGs that passes `validate-data-pack.mjs`.
- [ ] **Step 2:** Run `npm test -- tests/scripts.test.ts` to confirm failures.
- [ ] **Step 3:** Implement all three CLI scripts and wire `validate:data` and `check:privacy` npm scripts in `home-atlas/package.json`.
- [ ] **Step 4:** Run `npm test -- tests/scripts.test.ts && npm run validate:data && npm run check:privacy`.
- [ ] **Step 5:** Commit (`feat(scripts): add data-pack validator, two-tier privacy guard, and capture seeder`).

---

### Task 5: `@home-atlas/web` — Spatial Canvas, Pan/Pinch/Wheel Zoom, Base Toggle & Roof-Peel Renderer

**Files:**
- Create: `home-atlas/packages/web/vite.config.ts`, `index.html`, `src/main.tsx`, `src/styles.css`
- Create: `home-atlas/packages/web/src/api.ts`
- Create: `home-atlas/packages/web/src/hooks/useAtlasData.ts`
- Create: `home-atlas/packages/web/src/components/SpatialCanvas.tsx`
- Create: `home-atlas/packages/web/src/components/FloorSwitcher.tsx`
- Test: `home-atlas/packages/web/src/__tests__/api.test.ts`
- Test: `home-atlas/packages/web/src/__tests__/SpatialCanvas.test.tsx`

**Interfaces:**
- Consumes: `@home-atlas/shared` (`computeRoofPeelState`, `normalizedToPixel`, `pixelToNormalized`, `BootstrapPayload`, `Entity`, `LayerDefinition`, `LayerAnchor`).
- Produces:
  - `api.ts`: `fetchBootstrap()`, `upsertEntity()`, `deleteEntity()`, `updateLayerAnchor()`, `fetchNote()`, `saveNote()`, `fetchHaStates()`, `assetUrl(relPath)`, `subscribeEvents(onEvent)` — ALL using strictly relative `./api/...` paths.
  - `SpatialCanvas` component (pointer pan, cursor-centered wheel zoom, 2-finger pinch zoom, Satellite/Map variant switching, clickable entity pins + optional read-only polygon overlays, home footprint mask cross-fading roof into active rotated floor layer SVG/PNG, edit-mode pin drag callback, and programmatic `zoomToStreet()` / `zoomToHome()` controls).
  - `FloorSwitcher` floating pill (`Roof` / `Upper` / `Ground` / `Loft` derived dynamically from `layers` in `manifest`).

- [ ] **Step 1:** Run `npx -y modern-web-guidance@latest search` & `retrieve` for modern CSS dark mode/color-scheme, pointer/touch zoom accessibility, and dialogs/popovers before writing UI code.
- [ ] **Step 2 (TDD):** Write failing `api.test.ts` asserting **Review Focus #1**: every API call and `assetUrl()` starts with `./api/` (never `/api/`) and `vite.config.ts` sets `base: './'`.
- [ ] **Step 3 (TDD):** Write failing `SpatialCanvas.test.tsx` verifying:
  - Renders base street image and switches `src` when Satellite/Map variant toggles.
  - Renders entity pins and invokes `onSelectEntity` on click.
  - Zooming into Home crosses `peelStartScale`, renders the default Upper Floor overlay with opacity `> 0`, and reveals `FloorSwitcher` allowing switching to Ground Floor.
  - **Review Focus #4:** Zooming past `peelFullScale` centered away from Home keeps floor overlay hidden (`opacity: 0`) and `FloorSwitcher` hidden.
  - Edit mode pin drag invokes `onMoveEntityPin(entity, newPos)` with clamped normalized coordinates.
- [ ] **Step 4:** Run `npm test -w @home-atlas/web` to confirm failures.
- [ ] **Step 5:** Implement `vite.config.ts`, `index.html`, `styles.css`, `api.ts`, `useAtlasData.ts`, `SpatialCanvas.tsx`, and `FloorSwitcher.tsx`.
- [ ] **Step 6:** Run `npm test -w @home-atlas/web` and verify all pass.
- [ ] **Step 7:** Commit (`feat(web): add Ingress-safe API client, spatial zoom canvas, and roof-peel floor switcher`).

---

### Task 6: `@home-atlas/web` — Contextual Inspector, Mobile Sheet, Search (`Ctrl/Cmd+K`), Editor & HA Sensor Cards

**Files:**
- Create: `home-atlas/packages/web/src/components/ContextPanel.tsx`
- Create: `home-atlas/packages/web/src/components/EntityDetailEditor.tsx`
- Create: `home-atlas/packages/web/src/components/SearchPalette.tsx`
- Create: `home-atlas/packages/web/src/components/LayerCalibrator.tsx`
- Create: `home-atlas/packages/web/src/components/HaSensorBadges.tsx`
- Create: `home-atlas/packages/web/src/App.tsx`
- Test: `home-atlas/packages/web/src/__tests__/App.test.tsx`

**Interfaces:**
- Consumes: `SpatialCanvas`, `FloorSwitcher`, `api.ts`, `useAtlasData.ts`, `@home-atlas/shared`.
- Produces: Complete Home Atlas web UI:
  - Top floating bar: Site title, `Ctrl/Cmd+K` search trigger, Satellite/Map toggle, `Street` / `My House` quick-zoom buttons, `Edit Mode` toggle, and `+ Add Item`.
  - Responsive `ContextPanel` (desktop right sidebar / mobile collapsible bottom sheet) switching automatically between *Street & Neighbours Overview* (houses list, bin schedule summary, utility HA snapshot) and *Active Floor Overview* (rooms on floor, floor utilities/notes) or selected entity inspector.
  - `EntityDetailEditor`: renders structured fields from `collection.fieldSchema` (plus arbitrary extra key/value fields), tag pills, Markdown note viewer/editor, and Save/Delete actions wired to atomic server API.
  - `LayerCalibrator`: visible in Edit Mode when zoomed into an interior floor to nudge `x, y, width, height, rotationDeg` and save via `PUT ./api/layers/:id`.
  - `HaSensorBadges`: polls/fetches `./api/ha/states` for bound `haEntities` and renders crisp status pills (or subtle offline badge when HA isn't connected).
  - External agent update banner: auto-refreshes clean UI on SSE `change` event, or displays non-destructive *"Updated on disk — Reload"* banner when `isFormDirty === true`.

- [ ] **Step 1 (TDD):** Write failing `App.test.tsx` verifying:
  - Initial render displays Street Overview with demo houses, bin schedules, and utilities.
  - Opening Search (`Ctrl+K`), typing a house/neighbour/tag filters results and clicking one selects & pans to it.
  - Selecting a house opens its inspector, editing a field + Markdown note calls `PUT ./api/entities/...` and `PUT ./api/notes/...`.
  - **Review Focus #3:** Receiving an SSE `change` event while a form has unsaved edits does NOT wipe form inputs and shows the *"Updated on disk — Reload"* banner.
  - Rendering bound `haEntities` shows live values when `haConnected: true` and clean offline fallback when `haConnected: false`.
- [ ] **Step 2:** Run `npm test -w @home-atlas/web` to confirm failures.
- [ ] **Step 3:** Implement `ContextPanel.tsx`, `EntityDetailEditor.tsx`, `SearchPalette.tsx`, `LayerCalibrator.tsx`, `HaSensorBadges.tsx`, and `App.tsx`.
- [ ] **Step 4:** Run `npm test && npm run build` across all workspaces and verify everything passes with zero TypeScript errors.
- [ ] **Step 5:** Commit (`feat(web): add contextual inspector, search palette, entity/note editor, calibrator, and HA sensor badges`).

---

### Task 7: Full Production Build, Ingress Sub-Path & Browser Smoke Verification

**Files:**
- Modify: `home-atlas/packages/server/src/app.ts` (only if Ingress/SPA fallback polish needed)
- Test: `home-atlas/tests/e2e-ingress.test.ts`

**Interfaces:**
- Verifies: Built production bundle served by `@home-atlas/server` both directly and behind a simulated HA Ingress reverse proxy prefix (`/api/hassio_ingress/test_token/`).

- [ ] **Step 1:** Write `home-atlas/tests/e2e-ingress.test.ts` spinning up the production server (`webDistDir` built) behind a lightweight Express sub-path proxy mounted at `/api/hassio_ingress/test_token`, verifying HTML, JS/CSS assets, `./api/bootstrap`, `./api/assets/*`, and `./api/entities/*` all return HTTP `200` with zero root-path leaks.
- [ ] **Step 2:** Run `npm run build && npm test && npm run validate:data && npm run check:privacy`.
- [ ] **Step 3:** Launch the production server locally against `demo-data/` (ephemeral port), inspect in the built-in browser subagent at both desktop (`1440×900`) and mobile (`390×844`) viewports: verify street render, Satellite↔Map toggle, zooming into *14 Oakwood Close* smoothly peeling the roof into Upper Floor, switching to Ground Floor, opening `Ctrl+K` search, and saving an edit cleanly. Stop the local server afterward.
- [ ] **Step 4:** Commit any fixes (`test: add HA Ingress sub-path integration test and verify production bundle`).

---

### Task 8: Seed Private Real Data Pack (`../home-atlas-data`) & Final Privacy Audit

**Files:**
- Create (OUTSIDE public repo): `../home-atlas-data/` (`AGENTS.md`, `manifest.json`, `assets/{street-satellite.png,street-map.png,floor-upper.svg,floor-ground.svg}`, `layers/{street,floor-upper,floor-ground}.json`, `entities/{houses,rooms,utilities,schedules,local}.json`, `notes/{house-home,bins}.md`)

**Interfaces:**
- Consumes: `home-atlas/scripts/seed-from-capture.mjs`, `home-atlas/scripts/validate-data-pack.mjs`, `home-atlas/scripts/check-privacy.mjs`, and the already-verified clean street capture artifacts in this conversation's artifact directory.

- [ ] **Step 1:** Measure the Home roof bounding box and rotation angle (`{ x, y, width, height, rotationDeg }`) accurately from the clean street map layer (`719×737`).
- [ ] **Step 2:** Run `seed-from-capture.mjs` to create `../home-atlas-data` populated with all 28 verified houses, clean matched satellite & map PNGs, calibrated Home roof anchor, editable placeholder Upper Floor & Ground Floor SVGs (clearly labeled as starter layouts), starter `utilities` (electricity, gas, water, broadband), `schedules` (bins), `local` notes, and `AGENTS.md`.
- [ ] **Step 3:** Validate the private data pack:
  `cd ./home-atlas && npm run validate:data -- ../home-atlas-data`
  Expected: `PASS` with 0 errors.
- [ ] **Step 4:** Run the strict two-tier privacy audit against the public repo:
  `cd ./home-atlas && PRIVATE_DATA_DIR=../home-atlas-data npm run check:privacy`
  Expected: `PASS` — zero real street/postcode/resident strings or asset hashes anywhere in `.`.
- [ ] **Step 5:** Start Home Atlas temporarily pointed at `DATA_DIR=../home-atlas-data` and verify in the browser subagent that the real street renders cleanly, Satellite↔Map toggle aligns 1:1, and zooming into Home peels the roof cleanly into the Upper Floor template. Stop the server afterward.
- [ ] **Step 6:** Final `git status` & full `npm test && npm run build && npm run check:privacy` check inside `.` before hand-off (with clear instructions for pushing `.` to `https://github.com/MAWoodMain/home-atlas` and installing it in Home Assistant Supervisor!).
