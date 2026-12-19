# Home Atlas

A personal, spatially organised hub for a home and its surrounding street — built as a **Home Assistant Supervisor Add-on** with semantic zoom ("roof-peel" into multi-storey floor plans) and plain, schema-validated JSON + Markdown files for seamless editing by both humans and AI agents.

## Highlights

- **Spatial semantic zoom & roof-peel:** Pan and zoom smoothly from a street overview into your home, fading the roof away to reveal aligned Upper and Ground floor plans.
- **Pixel-aligned base views:** Toggle cleanly between **Satellite** and **Map** street layers with zero shift.
- **Agent-first plain-file storage:** Every house, room, utility, schedule, and note lives in schema-validated JSON and Markdown files (`manifest.json`, `layers/`, `entities/`, `notes/`, `assets/`).
- **Strict public/private separation:** This public repository contains only the generic application engine, HA Add-on packaging, CI/CD, and a fictional demo pack (*14 Oakwood Close*, `XX00 0XX`). Your real home data stays private in `/homeassistant/home-atlas` (or a separate local directory).
- **Home Assistant Ingress & live states:** Runs inside Home Assistant Supervisor via Ingress with read-only live entity badges via `SUPERVISOR_TOKEN`.

## Repository Layout

- `repository.yaml` — Home Assistant Add-on Repository descriptor
- `home-atlas/` — Add-on build context and npm workspaces monorepo (`@home-atlas/shared`, `@home-atlas/server`, `@home-atlas/web`)
- `home-atlas/demo-data/` — Fictional anonymized demo data pack (*14 Oakwood Close*, `XX00 0XX`)
- `docs/superpowers/specs/` — Architecture & design specification

## Local Development

```bash
cd home-atlas
npm install
npm test
npm run build
```

See [home-atlas/DOCS.md](home-atlas/DOCS.md) for Home Assistant Supervisor installation and data pack configuration.
