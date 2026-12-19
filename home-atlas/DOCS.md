# Home Atlas — Home Assistant Add-on

**Home Atlas** is a spatial hub for your home, street, and household notes. Zoom smoothly from your street and neighbours into your home to peel away the roof and inspect Upper and Ground floor plans, edit details in the browser or with AI agents via plain JSON & Markdown files, and bind read-only live Home Assistant entities.

## Installation

1. In Home Assistant, go to **Settings → Add-ons → Add-on Store → ⋮ → Repositories**.
2. Add `https://github.com/MAWoodMain/home-atlas`.
3. Install **Home Atlas** and start the add-on.
4. Click **Open Web UI** (or enable **Show in sidebar** for quick Ingress access).

## Configuration

| Option | Default | Description |
| :--- | :--- | :--- |
| `data_dir` | `/homeassistant/home-atlas` | Directory storing your private data pack (`manifest.json`, `layers/`, `entities/`, `notes/`, `assets/`). Stored inside `/homeassistant` so it is included in Home Assistant backups. |
| `seed_demo_if_empty` | `true` | If `data_dir` is empty on first boot, seeds the fictional *14 Oakwood Close* demo pack so you can explore immediately. Set to `false` once using your own data pack. |

## Using Your Own Private Data Pack

Replace the contents of `/homeassistant/home-atlas` (via Samba, SSH, or Studio Code Server) with your own `manifest.json`, `layers/`, `entities/`, `notes/`, and `assets/`. Keep all personal data strictly outside any public repository.

## Live Home Assistant Entities

Attach any entity ID under `haEntities` in an entity JSON record (e.g., `sensor.electricity_meter_power` or `calendar.bin_collection`). The add-on reads states via `SUPERVISOR_TOKEN` with zero manual token configuration.
