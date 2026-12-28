# Home Atlas Data Pack Guide (For AI Agents)

This directory is a self-contained **Home Atlas Data Pack** (*14 Oakwood Close*, fictional demo postcode `XX00 0XX`).

## Directory Structure

- `manifest.json` — Top-level site metadata, `zoomTransitions`, ordered `layers`, and extensible `collections`.
- `layers/*.json` — Spatial layer definitions:
  - `street.json`: Base exterior layer (`800×600`) with pixel-aligned `variants` (`satellite`, `map`).
  - `floor-upper.json`, `floor-ground.json`: Child interior layers anchored onto `parentEntityId` (`house-14`) via normalized `{ x, y, width, height, rotationDeg }` (center `x, y` in `0..1`, `width`/`height` as fractions of parent canvas).
- `entities/*.json` — One JSON file per collection (`{ "collection": "<id>", "entities": [ ... ] }`). Properties can include a structured `occupants` array (`{ id, kind: "adult" | "child" | "pet", confidence: "confirmed" | "likely" | "unsure", name?, description?, roleOrSpecies?, approxAge?, count?, contact?, notes?, former? }`) — `name` is optional when unsure as long as `description` or `roleOrSpecies` is set.
- `notes/*.md` — UTF-8 Markdown notes referenced via `noteFile` (relative path like `notes/house-14.md`).
- `assets/*` — Local SVG/PNG imagery referenced by layers.

## Editing Rules

1. **Keep coordinates normalized (`0..1`):** Every entity `position` uses `{ "x": 0..1, "y": 0..1 }` relative to its `layerId`.
2. **Preserve required fields:** Each entity requires `id`, `collection`, `title`, `shortLabel`, `layerId`, `category`, `tags`, `fields`, and ISO `updatedAt`.
3. **Use 2-space formatted JSON:** Keep diffs minimal and deterministic.
4. **Never commit real PII to public demo-data:** This demo pack must remain 100% fictional (*14 Oakwood Close*, `XX00 0XX`).
5. **Validate after edits:** Run `npm run validate:data` from `home-atlas/` after modifying files.
