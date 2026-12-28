// @vitest-environment jsdom
import "../setupTests.js";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BootstrapPayload, HaStatesResponse } from "@home-atlas/shared";
import { App, getViewportForEntity } from "../App.js";

function makeDemoBootstrap(options?: { haConnected?: boolean; title?: string }): BootstrapPayload {
  return {
    manifest: {
      version: 1,
      title: options?.title ?? "14 Oakwood Close — Home Atlas",
      subtitle: "Oakwood Close, Meadowbrook, XX00 0XX (Demo)",
      defaultLayerId: "street",
      homeEntityId: "house-14",
      zoomTransitions: {
        peelStartScale: 2.8,
        peelFullScale: 4.2
      },
      layers: ["layers/street.json", "layers/floor-upper.json", "layers/floor-ground.json"],
      collections: [
        {
          id: "houses",
          label: "Street & Neighbours",
          icon: "home",
          layerScope: "street",
          file: "entities/houses.json",
          fieldSchema: [
            { key: "houseNumber", label: "House No.", type: "text" },
            { key: "residents", label: "Residents", type: "text" },
            { key: "pets", label: "Pets", type: "text" },
            { key: "contact", label: "Contact", type: "text" },
            { key: "binArrangement", label: "Bins & Access", type: "text" }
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
    },
    layers: [
      {
        id: "street",
        label: "Oakwood Close",
        kind: "base",
        levelGroup: "exterior",
        dimensions: { width: 800, height: 600, scalePxPerMeter: 14.5 },
        defaultVariantId: "satellite",
        variants: [
          { id: "satellite", label: "Satellite", asset: "assets/street-satellite.svg" },
          { id: "map", label: "Map", asset: "assets/street-map.svg" }
        ]
      },
      {
        id: "floor-upper",
        label: "Upper Floor",
        shortLabel: "Upper",
        kind: "child",
        parentLayerId: "street",
        parentEntityId: "house-14",
        levelGroup: "interior",
        floorOrder: 1,
        defaultOnZoomIn: true,
        dimensions: { width: 800, height: 600, scalePxPerMeter: 70 },
        asset: "assets/floor-upper.svg",
        anchor: { x: 0.525, y: 0.74, width: 0.14, height: 0.14, rotationDeg: 15 }
      },
      {
        id: "floor-ground",
        label: "Ground Floor",
        shortLabel: "Ground",
        kind: "child",
        parentLayerId: "street",
        parentEntityId: "house-14",
        levelGroup: "interior",
        floorOrder: 0,
        defaultOnZoomIn: false,
        dimensions: { width: 800, height: 600, scalePxPerMeter: 70 },
        asset: "assets/floor-ground.svg",
        anchor: { x: 0.525, y: 0.74, width: 0.14, height: 0.14, rotationDeg: 15 }
      }
    ],
    entities: {
      houses: [
        {
          id: "house-2",
          collection: "houses",
          title: "2 Oakwood Close",
          shortLabel: "No. 2",
          layerId: "street",
          position: { x: 0.15, y: 0.26 },
          category: "neighbour",
          tags: ["neighbour", "north-side"],
          fields: {
            houseNumber: "2",
            residents: "Arthur & Brenda Vance",
            pets: "Pippin (corgi)",
            contact: "555-0102",
            binArrangement: "Stores bins beside garage"
          },
          occupants: [
            {
              id: "occ-h2-arthur",
              kind: "adult",
              name: "Arthur Vance",
              confidence: "confirmed"
            },
            {
              id: "occ-h2-kids",
              kind: "child",
              description: "Kids playing in front garden",
              confidence: "unsure",
              count: "2?"
            },
            {
              id: "occ-h2-pippin",
              kind: "pet",
              name: "Pippin",
              roleOrSpecies: "Corgi",
              confidence: "confirmed"
            },
            {
              id: "occ-h2-former",
              kind: "adult",
              name: "Graham Cole",
              confidence: "confirmed",
              former: true
            }
          ],
          updatedAt: "2026-12-19T12:00:00Z"
        },
        {
          id: "house-12",
          collection: "houses",
          title: "12 Oakwood Close",
          shortLabel: "No. 12",
          layerId: "street",
          position: { x: 0.885, y: 0.61 },
          category: "neighbour",
          tags: ["neighbour", "cul-de-sac", "parcel-drop"],
          fields: {
            houseNumber: "12",
            residents: "Hannah Lin & Owen Brooks",
            pets: "Bramble (tabby cat)",
            contact: "555-0112",
            binArrangement: "Regularly swaps parcel drop-offs with No. 14"
          },
          occupants: [
            {
              id: "occ-h12-couple",
              kind: "adult",
              description: "Couple with silver estate car",
              confidence: "unsure",
              count: "2"
            }
          ],
          updatedAt: "2026-12-19T12:00:00Z"
        },
        {
          id: "house-14",
          collection: "houses",
          title: "14 Oakwood Close (Home)",
          shortLabel: "No. 14 (Home)",
          isHome: true,
          layerId: "street",
          position: { x: 0.525, y: 0.74 },
          category: "home",
          tags: ["home", "solar", "ev-charger"],
          fields: {
            houseNumber: "14",
            residents: "Jordan & Alex Mercer",
            pets: "Maple (spaniel)",
            contact: "555-0114",
            binArrangement: "Side alley beside utility door; postcode XX00 0XX",
            customKey: "Spare loft ladder"
          },
          haEntities: [
            {
              entityId: "sensor.demo_home_power",
              label: "Home Power",
              unitOverride: "W"
            }
          ],
          noteFile: "notes/house-14.md",
          updatedAt: "2026-12-19T12:00:00Z"
        }
      ],
      rooms: [
        {
          id: "room-master-bedroom",
          collection: "rooms",
          title: "Master Bedroom",
          shortLabel: "Master",
          layerId: "floor-upper",
          position: { x: 0.269, y: 0.292 },
          category: "bedroom",
          tags: ["upper-floor", "front"],
          fields: {
            floor: "Upper Floor",
            dimensions: "4.2m x 3.4m",
            keyFixtures: "Fitted wardrobes, loft hatch access"
          },
          haEntities: [
            { entityId: "sensor.demo_master_temp", label: "Temperature" }
          ],
          updatedAt: "2026-12-19T12:00:00Z"
        },
        {
          id: "room-kitchen",
          collection: "rooms",
          title: "Kitchen / Diner",
          shortLabel: "Kitchen",
          layerId: "floor-ground",
          position: { x: 0.363, y: 0.267 },
          category: "kitchen",
          tags: ["ground-floor", "appliances"],
          fields: {
            floor: "Ground Floor",
            dimensions: "6.1m x 2.9m",
            keyFixtures: "Induction hob isolator"
          },
          updatedAt: "2026-12-19T12:00:00Z"
        }
      ],
      utilities: [
        {
          id: "util-electricity",
          collection: "utilities",
          title: "Electricity & Consumer Unit",
          shortLabel: "Elec",
          layerId: "floor-ground",
          position: { x: 0.908, y: 0.352 },
          category: "electricity",
          tags: ["meter", "fuse-box", "solar"],
          fields: {
            provider: "Meadow Energy Co-op",
            accountRef: "MEC-1400-EL",
            location: "Utility room east wall",
            tariff: "Day/Night EV Smart Tariff"
          },
          haEntities: [
            {
              entityId: "sensor.demo_electricity_power",
              label: "Grid Power",
              unitOverride: "W"
            }
          ],
          updatedAt: "2026-12-19T12:00:00Z"
        }
      ],
      schedules: [
        {
          id: "sched-bins-refuse",
          collection: "schedules",
          title: "General Refuse Collection",
          shortLabel: "Black Bin",
          layerId: "street",
          position: { x: 0.495, y: 0.63 },
          category: "bins",
          tags: ["bins", "refuse", "fortnightly"],
          fields: {
            cadence: "Fortnightly (Week A)",
            collectionDay: "Wednesday 07:00",
            colour: "Black wheeled bin"
          },
          haEntities: [
            {
              entityId: "sensor.demo_next_black_bin",
              label: "Black Bin"
            }
          ],
          noteFile: "notes/bins.md",
          updatedAt: "2026-12-19T12:00:00Z"
        }
      ],
      local: [
        {
          id: "local-gp",
          collection: "local",
          title: "Meadowbrook Health Centre",
          shortLabel: "GP Surgery",
          layerId: "street",
          category: "healthcare",
          tags: ["gp", "pharmacy", "local"],
          fields: {
            address: "18 High Street, Meadowbrook, XX00 0XX",
            phone: "555-0200",
            hours: "Mon–Fri 08:00–18:30"
          },
          updatedAt: "2026-12-19T12:00:00Z"
        }
      ]
    },
    capabilities: {
      writable: true,
      haConnected: options?.haConnected ?? false
    },
    warnings: []
  };
}

interface MockServerOptions {
  bootstrap?: BootstrapPayload;
  haStates?: HaStatesResponse;
  notes?: Record<string, string>;
  holdNoteGet?: (name: string) => Promise<void> | undefined;
}

function setupMockServer(options: MockServerOptions = {}) {
  let currentBootstrap = structuredClone(options.bootstrap ?? makeDemoBootstrap());
  const notes = new Map<string, string>(
    Object.entries(
      options.notes ?? {
        "house-14.md": "# 14 Oakwood Close Notes\n\n- **Water Stopcock:** Behind washer.\n- Safe [link](https://example.com) and `code`.",
        "bins.md": "# Bin Notes\n\nPut out Tuesday 20:00."
      }
    )
  );
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];
  const sseListeners = new Map<string, (e: MessageEvent) => void>();

  class MockEventSource {
    addEventListener(type: string, cb: (e: MessageEvent) => void) {
      sseListeners.set(type, cb);
    }
    close() {}
  }
  vi.stubGlobal("EventSource", MockEventSource);

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const parsedBody =
      typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    calls.push({ url, method, body: parsedBody });

    if (url.endsWith("/api/bootstrap") && method === "GET") {
      return new Response(JSON.stringify(currentBootstrap), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    if (url.includes("/api/ha/states") && method === "GET") {
      const haPayload: HaStatesResponse = options.haStates ?? {
        connected: currentBootstrap.capabilities.haConnected,
        states: {}
      };
      return new Response(JSON.stringify(haPayload), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    if (url.includes("/api/notes/") && method === "GET") {
      const name = decodeURIComponent(url.split("/api/notes/")[1]);
      const gate = options.holdNoteGet?.(name);
      if (gate) {
        await gate;
      }
      const content = notes.get(name) ?? "";
      return new Response(JSON.stringify({ name, content }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    if (url.includes("/api/notes/") && method === "PUT") {
      const name = decodeURIComponent(url.split("/api/notes/")[1]);
      const content = String(parsedBody?.content ?? "");
      notes.set(name, content);
      return new Response(JSON.stringify({ name, content }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    if (url.includes("/api/entities/") && method === "POST") {
      const col = decodeURIComponent(url.split("/api/entities/")[1]);
      const list = currentBootstrap.entities[col] ?? [];
      currentBootstrap = {
        ...currentBootstrap,
        entities: {
          ...currentBootstrap.entities,
          [col]: [...list, parsedBody]
        }
      };
      return new Response(JSON.stringify(parsedBody), {
        status: 201,
        headers: { "Content-Type": "application/json" }
      });
    }

    if (url.includes("/api/entities/") && method === "PUT") {
      const parts = url.split("/api/entities/")[1].split("/");
      const col = decodeURIComponent(parts[0]);
      const id = decodeURIComponent(parts[1]);
      const list = currentBootstrap.entities[col] ?? [];
      currentBootstrap = {
        ...currentBootstrap,
        entities: {
          ...currentBootstrap.entities,
          [col]: list.map((e) => (e.id === id ? parsedBody : e))
        }
      };
      return new Response(JSON.stringify(parsedBody), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    if (url.includes("/api/entities/") && method === "DELETE") {
      const parts = url.split("/api/entities/")[1].split("/");
      const col = decodeURIComponent(parts[0]);
      const id = decodeURIComponent(parts[1]);
      const list = currentBootstrap.entities[col] ?? [];
      currentBootstrap = {
        ...currentBootstrap,
        entities: {
          ...currentBootstrap.entities,
          [col]: list.filter((e) => e.id !== id)
        }
      };
      return new Response(JSON.stringify({ ok: true, id, collection: col }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    if (url.includes("/api/layers/") && method === "PUT") {
      const layerId = decodeURIComponent(url.split("/api/layers/")[1]);
      const anchor = parsedBody?.anchor ?? parsedBody;
      let updatedLayer = currentBootstrap.layers.find((l) => l.id === layerId);
      if (updatedLayer) {
        updatedLayer = { ...updatedLayer, anchor };
        currentBootstrap = {
          ...currentBootstrap,
          layers: currentBootstrap.layers.map((l) => (l.id === layerId ? updatedLayer! : l))
        };
      }
      return new Response(JSON.stringify(updatedLayer), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    if (url.includes("/api/datapack/import") && method === "POST") {
      const modeParam = url.includes("mode=replace") ? "replace" : "merge";
      currentBootstrap = {
        ...currentBootstrap,
        manifest: {
          ...currentBootstrap.manifest,
          title: "14 Oakwood Close — Imported"
        }
      };
      return new Response(
        JSON.stringify({
          ok: true,
          mode: modeParam,
          filesImported: ["manifest.json", "assets/floor-upper.svg"],
          bootstrap: currentBootstrap
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" }
        }
      );
    }

    if (url.includes("/api/assets/") && method === "PUT") {
      const filename = decodeURIComponent(url.split("/api/assets/")[1]);
      return new Response(
        JSON.stringify({
          ok: true,
          asset: `assets/${filename}`,
          bytes: 42
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" }
        }
      );
    }

    return new Response(JSON.stringify({ error: `Unhandled mock ${method} ${url}` }), {
      status: 404,
      headers: { "Content-Type": "application/json" }
    });
  });

  vi.stubGlobal("fetch", fetchMock);

  return {
    calls,
    notes,
    setNote: (name: string, content: string) => {
      notes.set(name, content);
    },
    setBootstrap: (next: BootstrapPayload) => {
      currentBootstrap = structuredClone(next);
    },
    emitSseChange: (path = "entities/houses.json") => {
      sseListeners.get("change")?.(
        new MessageEvent("change", {
          data: JSON.stringify({ at: "2026-12-19T12:05:00Z", path })
        })
      );
    }
  };
}

describe("Home Atlas App", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("displays Street Overview with demo houses, bin schedules, utilities, and local info on initial render", async () => {
    setupMockServer();
    render(<App />);

    const panel = await screen.findByRole("complementary", { name: /inspector|overview|context/i });
    expect(within(panel).getByText(/Street & Neighbours/i)).toBeInTheDocument();
    expect(within(panel).getByText("14 Oakwood Close (Home)")).toBeInTheDocument();
    expect(within(panel).getByText("2 Oakwood Close")).toBeInTheDocument();
    expect(within(panel).getByText("General Refuse Collection")).toBeInTheDocument();
    expect(within(panel).getByText("Electricity & Consumer Unit")).toBeInTheDocument();
    expect(within(panel).getByText("Meadowbrook Health Centre")).toBeInTheDocument();
  });

  it("opens Search with Ctrl+K, filters by neighbour/tag/room, and clicking a result selects & pans to it", async () => {
    setupMockServer();
    render(<App />);

    await screen.findByRole("complementary", { name: /inspector|overview|context/i });

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    const searchInput = await screen.findByRole("searchbox", { name: /search/i });
    fireEvent.change(searchInput, { target: { value: "parcel-drop" } });

    const dialog = searchInput.closest("dialog")!;
    expect(within(dialog).getByText("12 Oakwood Close")).toBeInTheDocument();
    expect(within(dialog).queryByText("2 Oakwood Close")).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: /12 Oakwood Close/i }));

    // Selecting result closes dialog and opens entity detail in ContextPanel
    await waitFor(() => {
      expect(screen.queryByRole("searchbox", { name: /search/i })).not.toBeInTheDocument();
    });
    const panel = screen.getByRole("complementary", { name: /inspector|overview|context/i });
    expect(within(panel).getByRole("heading", { name: "12 Oakwood Close" })).toBeInTheDocument();
    expect(within(panel).getByText("Hannah Lin & Owen Brooks")).toBeInTheDocument();

    // Searching an interior room zooms in, peels the roof, and switches to its floor
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const searchInput2 = await screen.findByRole("searchbox", { name: /search/i });
    fireEvent.change(searchInput2, { target: { value: "Master Bedroom" } });
    fireEvent.click(
      within(searchInput2.closest("dialog")!).getByRole("button", { name: /Master Bedroom/i })
    );
    await waitFor(() => {
      expect(within(panel).getByRole("heading", { name: "Master Bedroom" })).toBeInTheDocument();
    });
    expect(screen.getByTestId("interior-floor-overlay")).toHaveAttribute("data-peeled", "true");
  });

  it("opens house inspector, renders fields & Markdown note, and saves edits via PUT /api/entities & PUT /api/notes", async () => {
    const server = setupMockServer();
    render(<App />);

    await screen.findByText("14 Oakwood Close (Home)");

    // Click the house pin on the canvas
    fireEvent.click(screen.getByRole("button", { name: "14 Oakwood Close (Home)" }));

    const panel = screen.getByRole("complementary", { name: /inspector|overview|context/i });
    await waitFor(() => {
      expect(within(panel).getByText(/Behind washer/i)).toBeInTheDocument();
    });
    expect(within(panel).getByText("Spare loft ladder")).toBeInTheDocument();

    // Enter edit mode for the entity
    fireEvent.click(within(panel).getByRole("button", { name: /^Edit$/i }));

    const residentsInput = within(panel).getByLabelText("Residents") as HTMLInputElement;
    fireEvent.change(residentsInput, { target: { value: "Jordan, Alex & Sam Mercer" } });

    const noteTextarea = within(panel).getByLabelText(/Markdown Note/i) as HTMLTextAreaElement;
    fireEvent.change(noteTextarea, { target: { value: "# Updated Notes\n\nStopcock tested OK." } });

    fireEvent.click(within(panel).getByRole("button", { name: /^Save$/i }));

    await waitFor(() => {
      expect(
        server.calls.some(
          (c) => c.method === "PUT" && c.url.includes("/api/entities/houses/house-14")
        )
      ).toBe(true);
      expect(
        server.calls.some(
          (c) => c.method === "PUT" && c.url.includes("/api/notes/house-14.md")
        )
      ).toBe(true);
    });

    const entityPut = server.calls.find(
      (c) => c.method === "PUT" && c.url.includes("/api/entities/houses/house-14")
    );
    expect((entityPut?.body as { fields: { residents: string } }).fields.residents).toBe(
      "Jordan, Alex & Sam Mercer"
    );
    const notePut = server.calls.find(
      (c) => c.method === "PUT" && c.url.includes("/api/notes/house-14.md")
    );
    expect((notePut?.body as { content: string }).content).toBe(
      "# Updated Notes\n\nStopcock tested OK."
    );
  });

  it("Review Focus #3: preserves dirty form inputs when SSE change arrives and shows Updated on disk — Reload banner", async () => {
    const server = setupMockServer();
    render(<App />);

    await screen.findByText("14 Oakwood Close (Home)");
    fireEvent.click(screen.getByRole("button", { name: "14 Oakwood Close (Home)" }));

    const panel = screen.getByRole("complementary", { name: /inspector|overview|context/i });
    await waitFor(() => {
      expect(within(panel).getByText(/Behind washer/i)).toBeInTheDocument();
    });

    fireEvent.click(within(panel).getByRole("button", { name: /^Edit$/i }));

    const residentsInput = within(panel).getByLabelText("Residents") as HTMLInputElement;
    fireEvent.change(residentsInput, { target: { value: "Unsaved Draft Resident" } });

    // Prepare external update on server
    const updatedBootstrap = makeDemoBootstrap();
    updatedBootstrap.entities.houses = updatedBootstrap.entities.houses.map((h) =>
      h.id === "house-14"
        ? { ...h, fields: { ...h.fields, residents: "External Agent Edit" } }
        : h
    );
    server.setBootstrap(updatedBootstrap);

    // Emit SSE change while form is dirty
    await act(async () => {
      server.emitSseChange("entities/houses.json");
    });

    // Banner appears and unsaved input is NOT wiped
    expect(within(panel).getByText(/Updated on disk/i)).toBeInTheDocument();
    expect(residentsInput.value).toBe("Unsaved Draft Resident");

    // Clicking Reload applies external edit
    fireEvent.click(within(panel).getByRole("button", { name: /^Reload$/i }));
    await waitFor(() => {
      expect(within(panel).queryByText(/Updated on disk/i)).not.toBeInTheDocument();
      expect(within(panel).getByLabelText("Residents")).toHaveValue("External Agent Edit");
    });
  });

  it("renders live HA sensor values when haConnected is true and clean offline badge when haConnected is false", async () => {
    const connectedBootstrap = makeDemoBootstrap({ haConnected: true });
    setupMockServer({
      bootstrap: connectedBootstrap,
      haStates: {
        connected: true,
        states: {
          "sensor.demo_home_power": {
            entityId: "sensor.demo_home_power",
            state: "642",
            unitOfMeasurement: "W",
            friendlyName: "Home Power Meter",
            attributes: {}
          },
          "sensor.demo_electricity_power": {
            entityId: "sensor.demo_electricity_power",
            state: "410",
            unitOfMeasurement: "W",
            friendlyName: "Grid Meter",
            attributes: {}
          },
          "sensor.demo_next_black_bin": {
            entityId: "sensor.demo_next_black_bin",
            state: "3 days",
            friendlyName: "Next Black Bin",
            attributes: {}
          }
        }
      }
    });

    const { unmount } = render(<App />);
    const panel = await screen.findByRole("complementary", { name: /inspector|overview|context/i });

    await waitFor(() => {
      expect(within(panel).getByText(/642\s*W/)).toBeInTheDocument();
    });
    expect(within(panel).getByText(/410\s*W/)).toBeInTheDocument();
    unmount();

    // Unavailable/unknown states should omit units (e.g. "unavailable", not "unavailable W")
    cleanup();
    setupMockServer({
      bootstrap: makeDemoBootstrap({ haConnected: true }),
      haStates: {
        connected: true,
        states: {
          "sensor.demo_home_power": {
            entityId: "sensor.demo_home_power",
            state: "unavailable",
            unitOfMeasurement: "W",
            friendlyName: "Home Power Meter",
            attributes: {}
          },
          "sensor.demo_next_black_bin": {
            entityId: "sensor.demo_next_black_bin",
            state: "unknown",
            unitOfMeasurement: "days",
            friendlyName: "Next Black Bin",
            attributes: {}
          }
        }
      }
    });
    render(<App />);
    const unavailablePanel = await screen.findByRole("complementary", {
      name: /inspector|overview|context/i
    });
    await waitFor(() => {
      expect(within(unavailablePanel).getByText("unavailable")).toBeInTheDocument();
    });
    expect(within(unavailablePanel).queryByText(/unavailable\s+W/i)).not.toBeInTheDocument();
    expect(within(unavailablePanel).getByText("unknown")).toBeInTheDocument();
    expect(within(unavailablePanel).queryByText(/unknown\s+days/i)).not.toBeInTheDocument();

    // Now offline mode
    cleanup();
    setupMockServer({
      bootstrap: makeDemoBootstrap({ haConnected: false })
    });
    render(<App />);
    const offlinePanel = await screen.findByRole("complementary", {
      name: /inspector|overview|context/i
    });
    expect(within(offlinePanel).getAllByText(/HA offline/i).length).toBeGreaterThan(0);
  });

  it("switches ContextPanel to Active Floor Overview on My House zoom and saves LayerCalibrator anchor in Edit Mode", async () => {
    const server = setupMockServer();
    render(<App />);

    await screen.findByRole("complementary", { name: /inspector|overview|context/i });

    // Click "My House" zoom preset
    fireEvent.click(screen.getByRole("button", { name: "My House" }));

    const panel = screen.getByRole("complementary", { name: /inspector|overview|context/i });
    await waitFor(() => {
      expect(within(panel).getByText("Upper Floor")).toBeInTheDocument();
    });
    expect(within(panel).getByText("Master Bedroom")).toBeInTheDocument();
    expect(within(panel).queryByText("Kitchen / Diner")).not.toBeInTheDocument();

    // Toggle Edit Mode to reveal LayerCalibrator
    fireEvent.click(screen.getByRole("button", { name: /Edit Mode/i }));
    const rotationInput = within(panel).getByRole("spinbutton", {
      name: /Rotation/i
    }) as HTMLInputElement;
    fireEvent.change(rotationInput, { target: { value: "22" } });

    // Live preview updates SpatialCanvas overlay rotation
    const overlay = screen.getByTestId("interior-floor-overlay");
    expect(overlay.style.transform).toContain("rotate(22deg)");

    // Clearing the numeric input while typing must not snap rotation back to 0deg
    fireEvent.change(rotationInput, { target: { value: "" } });
    expect(overlay.style.transform).toContain("rotate(22deg)");

    fireEvent.click(within(panel).getByRole("button", { name: /Save Alignment/i }));
    await waitFor(() => {
      expect(
        server.calls.some((c) => c.method === "PUT" && c.url.includes("/api/layers/floor-upper"))
      ).toBe(true);
    });

    // Switching floor via FloorSwitcher updates Active Floor Overview to Ground Floor
    fireEvent.click(screen.getByRole("button", { name: "Ground Floor" }));
    await waitFor(() => {
      expect(within(panel).getByRole("heading", { name: "Ground Floor" })).toBeInTheDocument();
    });
    expect(within(panel).getByText("Kitchen / Diner")).toBeInTheDocument();
    expect(within(panel).getByText("Electricity & Consumer Unit")).toBeInTheDocument();
  });

  it("supports creating a new item via + Add, deleting an item, and sanitizing unsafe Markdown", async () => {
    const server = setupMockServer({
      notes: {
        "house-14.md":
          "# Notes\n\n<script>alert(1)</script>\n\n[Bad Link](javascript:alert(1)) and [Good Link](https://example.org)"
      }
    });
    render(<App />);

    await screen.findByText("14 Oakwood Close (Home)");

    // Safe Markdown check on house-14
    fireEvent.click(screen.getByRole("button", { name: "14 Oakwood Close (Home)" }));
    const panel = screen.getByRole("complementary", { name: /inspector|overview|context/i });
    await waitFor(() => {
      expect(within(panel).getByRole("link", { name: "Good Link" })).toHaveAttribute(
        "href",
        "https://example.org"
      );
    });
    expect(within(panel).queryByRole("link", { name: "Bad Link" })).not.toBeInTheDocument();
    expect(panel.querySelector("script")).toBeNull();

    // Create a new item via + Add
    fireEvent.click(screen.getByRole("button", { name: /\+ Add/i }));
    fireEvent.change(within(panel).getByLabelText("Title"), {
      target: { value: "EV Charger Point" }
    });
    fireEvent.change(within(panel).getByLabelText("Pin Label"), {
      target: { value: "EV" }
    });
    fireEvent.click(within(panel).getByRole("button", { name: /^Save$/i }));

    await waitFor(() => {
      expect(
        server.calls.some((c) => c.method === "POST" && c.url.includes("/api/entities/houses"))
      ).toBe(true);
    });
    expect(within(panel).getByRole("heading", { name: "EV Charger Point" })).toBeInTheDocument();

    // Delete the newly created item
    fireEvent.click(within(panel).getByRole("button", { name: /^Edit$/i }));
    fireEvent.click(within(panel).getByRole("button", { name: /^Delete$/i }));
    fireEvent.click(within(panel).getByRole("button", { name: /^Confirm Delete$/i }));

    await waitFor(() => {
      expect(
        server.calls.some((c) => c.method === "DELETE" && c.url.includes("/api/entities/houses/"))
      ).toBe(true);
    });

    for (const call of server.calls) {
      expect(call.url.startsWith("./api/")).toBe(true);
    }
  });

  it("does not overwrite Markdown note with empty string when delayed fetchNote resolves after editing Title", async () => {
    let releaseNote!: () => void;
    const noteGate = new Promise<void>((resolve) => {
      releaseNote = resolve;
    });

    const server = setupMockServer({
      notes: {
        "house-14.md": "# House 14\n\nImportant stopcock details."
      },
      holdNoteGet: (name) => (name === "house-14.md" ? noteGate : undefined)
    });

    render(<App />);
    await screen.findByText("14 Oakwood Close (Home)");

    fireEvent.click(screen.getByRole("button", { name: "14 Oakwood Close (Home)" }));
    const panel = screen.getByRole("complementary", { name: /inspector|overview|context/i });

    // Enter edit mode before fetchNote resolves
    fireEvent.click(within(panel).getByRole("button", { name: /^Edit$/i }));

    const noteTextarea = within(panel).getByLabelText(/Markdown Note/i) as HTMLTextAreaElement;
    expect(noteTextarea).toBeDisabled();
    expect(noteTextarea.placeholder).toMatch(/Loading note/i);

    const titleInput = within(panel).getByLabelText("Title") as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "14 Oakwood Close — Renamed" } });

    // Resolve delayed fetchNote after Title was already edited
    await act(async () => {
      releaseNote();
    });

    await waitFor(() => {
      expect(noteTextarea).not.toBeDisabled();
      expect(noteTextarea.value).toBe("# House 14\n\nImportant stopcock details.");
    });

    fireEvent.click(within(panel).getByRole("button", { name: /^Save$/i }));

    await waitFor(() => {
      expect(
        server.calls.some(
          (c) => c.method === "PUT" && c.url.includes("/api/entities/houses/house-14")
        )
      ).toBe(true);
    });

    // Note on disk must NOT have been overwritten
    expect(
      server.calls.some((c) => c.method === "PUT" && c.url.includes("/api/notes/house-14.md"))
    ).toBe(false);
    expect(server.notes.get("house-14.md")).toBe("# House 14\n\nImportant stopcock details.");
  });

  it("re-fetches active Markdown note on clean SSE change event", async () => {
    const server = setupMockServer({
      notes: {
        "house-14.md": "# Notes\n\nBefore AI edit."
      }
    });
    render(<App />);

    await screen.findByText("14 Oakwood Close (Home)");
    fireEvent.click(screen.getByRole("button", { name: "14 Oakwood Close (Home)" }));

    const panel = screen.getByRole("complementary", { name: /inspector|overview|context/i });
    await waitFor(() => {
      expect(within(panel).getByText(/Before AI edit\./i)).toBeInTheDocument();
    });

    server.setNote("house-14.md", "# Notes\n\nUpdated by AI agent.");
    await act(async () => {
      server.emitSseChange("notes/house-14.md");
    });

    await waitFor(() => {
      expect(within(panel).getByText(/Updated by AI agent\./i)).toBeInTheDocument();
    });
  });

  it("lazily loads unvisited notes when SearchPalette opens and matches terms inside them", async () => {
    const server = setupMockServer({
      notes: {
        "house-14.md": "# 14 Notes\n\nMain stopcock is behind the washing machine.",
        "bins.md": "# Bin Notes\n\nPut the green bin out on Tuesday evening."
      }
    });
    render(<App />);

    await screen.findByRole("complementary", { name: /inspector|overview|context/i });

    // Open SearchPalette without opening any entity inspector first
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const searchInput = await screen.findByRole("searchbox", { name: /search/i });
    const dialog = searchInput.closest("dialog")!;

    fireEvent.change(searchInput, { target: { value: "green bin" } });
    await waitFor(() => {
      expect(within(dialog).getByText("General Refuse Collection")).toBeInTheDocument();
    });

    fireEvent.change(searchInput, { target: { value: "stopcock" } });
    await waitFor(() => {
      expect(within(dialog).getByText("14 Oakwood Close (Home)")).toBeInTheDocument();
    });

    for (const call of server.calls) {
      expect(call.url.startsWith("./api/")).toBe(true);
    }
  });

  it("prompts via window.confirm before discarding dirty edits when navigating away", async () => {
    setupMockServer();
    const confirmMock = vi.fn(() => false);
    vi.stubGlobal("confirm", confirmMock);

    render(<App />);
    await screen.findByText("14 Oakwood Close (Home)");

    fireEvent.click(screen.getByRole("button", { name: "14 Oakwood Close (Home)" }));
    const panel = screen.getByRole("complementary", { name: /inspector|overview|context/i });
    await waitFor(() => {
      expect(within(panel).getByText(/Behind washer/i)).toBeInTheDocument();
    });

    fireEvent.click(within(panel).getByRole("button", { name: /^Edit$/i }));
    const residentsInput = within(panel).getByLabelText("Residents") as HTMLInputElement;
    fireEvent.change(residentsInput, { target: { value: "Unsaved Edited Resident" } });

    // Cancel navigation to another pin
    fireEvent.click(screen.getByRole("button", { name: "2 Oakwood Close" }));
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(within(panel).getByLabelText("Residents")).toHaveValue("Unsaved Edited Resident");

    // Cancel navigation via + Add
    fireEvent.click(screen.getByRole("button", { name: /\+ Add/i }));
    expect(confirmMock).toHaveBeenCalledTimes(2);
    expect(within(panel).getByLabelText("Residents")).toHaveValue("Unsaved Edited Resident");

    // Confirm navigation proceeds
    confirmMock.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "2 Oakwood Close" }));
    expect(confirmMock).toHaveBeenCalledTimes(3);
    await waitFor(() => {
      expect(within(panel).getByRole("heading", { name: "2 Oakwood Close" })).toBeInTheDocument();
    });
  });

  it("computes pixel-space rotated center accurately for interior entities on a non-square canvas", () => {
    const bootstrap = makeDemoBootstrap();
    bootstrap.layers = bootstrap.layers.map((layer) => {
      if (layer.id === "street") {
        return { ...layer, dimensions: { width: 1000, height: 500, scalePxPerMeter: 14.5 } };
      }
      if (layer.id === "floor-upper") {
        return {
          ...layer,
          anchor: { x: 0.5, y: 0.5, width: 0.2, height: 0.2, rotationDeg: 90 }
        };
      }
      return layer;
    });

    const entity = {
      ...bootstrap.entities.rooms[0],
      layerId: "floor-upper",
      position: { x: 1.0, y: 0.5 }
    };

    const nextViewport = getViewportForEntity(entity, bootstrap, {
      scale: 1,
      centerX: 0.5,
      centerY: 0.5
    });

    expect(nextViewport.scale).toBe(bootstrap.manifest.zoomTransitions.peelFullScale + 0.6);
    expect(nextViewport.centerX).toBeCloseTo(0.5, 5);
    expect(nextViewport.centerY).toBeCloseTo(0.7, 5);

    // Small house anchor uses dynamic fitHomeScale (> 7.5x)
    bootstrap.layers = bootstrap.layers.map((layer) =>
      layer.id === "floor-upper"
        ? { ...layer, anchor: { x: 0.5, y: 0.5, width: 0.0529, height: 0.0389, rotationDeg: 0 } }
        : layer
    );
    const smallHouseViewport = getViewportForEntity(entity, bootstrap, {
      scale: 1,
      centerX: 0.5,
      centerY: 0.5
    });
    expect(smallHouseViewport.scale).toBeCloseTo(0.46 / 0.0529, 4);
  });

  it("renders arbitrary custom collections in Street Overview and auto-collapses sheet on mobile viewports", async () => {
    const bootstrap = makeDemoBootstrap();
    bootstrap.manifest.collections.push({
      id: "vehicles",
      label: "Vehicles & Bikes",
      icon: "car",
      layerScope: "street",
      file: "entities/vehicles.json",
      fieldSchema: [{ key: "reg", label: "Registration", type: "text" }]
    });
    bootstrap.entities.vehicles = [
      {
        id: "veh-cargo-bike",
        collection: "vehicles",
        title: "Cargo E-Bike",
        shortLabel: "Bike",
        layerId: "street",
        position: { x: 0.53, y: 0.72 },
        category: "bicycle",
        tags: ["ev"],
        fields: { reg: "BIKE-14" },
        updatedAt: "2026-12-19T12:00:00Z"
      }
    ];

    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("899px"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    );

    setupMockServer({ bootstrap });
    render(<App />);

    const panel = await screen.findByRole("complementary", { name: /inspector|overview|context/i });
    expect(panel).toHaveAttribute("data-collapsed", "true");

    // Expand bottom sheet on mobile and verify custom collection renders
    fireEvent.click(within(panel).getByRole("button", { name: /Expand inspector panel/i }));
    expect(panel).toHaveAttribute("data-collapsed", "false");
    expect(within(panel).getByRole("tab", { name: "Vehicles & Bikes" })).toBeInTheDocument();
    expect(within(panel).getByText("Cargo E-Bike")).toBeInTheDocument();
    expect(within(panel).getByText(/Registration: BIKE-14/)).toBeInTheDocument();
  });

  it("preserves floorOverride across mid-flight animateToViewport rAF frames when gliding from street view to a Ground Floor room", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36"
    );
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    );

    let nowMs = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => nowMs);

    let nextRafId = 1;
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id: number) => {
      rafCallbacks.delete(id);
    });

    const flushPendingRaf = (timestampMs: number) => {
      nowMs = timestampMs;
      const pending = Array.from(rafCallbacks.entries());
      rafCallbacks.clear();
      for (const [, cb] of pending) {
        cb(timestampMs);
      }
    };

    setupMockServer();
    render(<App />);

    await screen.findByRole("complementary", { name: /inspector|overview|context/i });

    // Open SearchPalette from Street View (scale = 1) and pick a Ground Floor room
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const searchInput = await screen.findByRole("searchbox", { name: /search/i });
    fireEvent.change(searchInput, { target: { value: "Kitchen" } });
    rafCallbacks.clear();
    fireEvent.click(
      within(searchInput.closest("dialog")!).getByRole("button", { name: /Kitchen \/ Diner/i })
    );

    await waitFor(() => {
      expect(rafCallbacks.size).toBeGreaterThanOrEqual(1);
    });

    // Mid-flight frame 1 (t = 20ms / 420ms): scale is still low (< peelStartScale, not home-focused yet)
    act(() => {
      flushPendingRaf(1020);
    });

    const overlay = screen.getByTestId("interior-floor-overlay");
    expect(overlay).toHaveAttribute("data-floor-override", "true");
    expect(screen.getByTestId("interior-floor-image")).toHaveAttribute(
      "data-floor-id",
      "floor-ground"
    );

    // Final frame (t = 500ms >= 420ms): lands on Kitchen in Ground Floor with floorOverride intact
    act(() => {
      flushPendingRaf(1500);
    });

    expect(overlay).toHaveAttribute("data-floor-override", "true");
    expect(overlay).toHaveAttribute("data-peeled", "true");
    expect(Number(overlay.style.opacity)).toBe(1);
    expect(screen.getByTestId("interior-floor-image")).toHaveAttribute(
      "data-floor-id",
      "floor-ground"
    );
    expect(screen.getByRole("button", { name: "Ground Floor" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // Manual wheel zoom-out away from the house resets floorOverride back to "auto"
    const canvas = screen.getByTestId("spatial-canvas");
    for (let i = 0; i < 8; i += 1) {
      fireEvent.wheel(canvas, { deltaY: 250, deltaMode: 0, clientX: 400, clientY: 300 });
    }
    expect(overlay).toHaveAttribute("data-floor-override", "false");
  });

  it("opens Data Pack dialog, imports a pack in merge mode, uploads a single asset with cache-busting, and exposes export link", async () => {
    const { calls } = setupMockServer();
    render(<App />);

    await screen.findByRole("complementary", { name: /inspector|overview|context/i });

    const baseImgBefore = screen.getByTestId("base-layer-image");
    expect(baseImgBefore.getAttribute("src")).toBe("./api/assets/street-satellite.svg?v=1");

    const dataButton = screen.getByRole("button", { name: /Data Pack/i });
    fireEvent.click(dataButton);

    const dialog = screen.getByRole("dialog", { name: /Data Pack & Assets/i });
    expect(dialog).toBeInTheDocument();

    // Export link points to relative ./api/datapack/export
    const exportLink = within(dialog).getByRole("link", {
      name: /Download Data Pack/i
    }) as HTMLAnchorElement;
    expect(exportLink.getAttribute("href")).toBe("./api/datapack/export");

    // Upload a Data Pack archive in default merge mode
    const packInput = within(dialog).getByLabelText(/Choose archive/i) as HTMLInputElement;
    const archiveFile = new File(["mock-tgz"], "update.tar.gz", { type: "application/gzip" });
    fireEvent.change(packInput, { target: { files: [archiveFile] } });

    const uploadPackBtn = within(dialog).getByRole("button", { name: /Upload & Apply/i });
    fireEvent.click(uploadPackBtn);

    await waitFor(() => {
      expect(within(dialog).getByText(/Imported 2 files \(merge mode\)\./i)).toBeInTheDocument();
    });

    const importCall = calls.find((c) => c.url.includes("/api/datapack/import"));
    expect(importCall).toMatchObject({
      url: "./api/datapack/import?mode=merge",
      method: "POST"
    });

    // Reloaded bootstrap updated title and bumped dataVersion on asset URLs
    await waitFor(() => {
      expect(screen.getByText("14 Oakwood Close — Imported")).toBeInTheDocument();
      expect(screen.getByTestId("base-layer-image").getAttribute("src")).toBe(
        "./api/assets/street-satellite.svg?v=2"
      );
    });

    // Quick single asset upload auto-fills filename and bumps dataVersion again
    const assetInput = within(dialog).getByLabelText(/Image file/i) as HTMLInputElement;
    const svgFile = new File(["<svg/>"], "floor-upper.svg", { type: "image/svg+xml" });
    fireEvent.change(assetInput, { target: { files: [svgFile] } });

    const targetFilenameInput = within(dialog).getByLabelText(
      /Target filename inside assets\//i
    ) as HTMLInputElement;
    expect(targetFilenameInput.value).toBe("floor-upper.svg");

    const uploadAssetBtn = within(dialog).getByRole("button", { name: /Upload Asset/i });
    fireEvent.click(uploadAssetBtn);

    await waitFor(() => {
      expect(
        within(dialog).getByText(/Uploaded assets\/floor-upper\.svg \(42 bytes\)\./i)
      ).toBeInTheDocument();
    });

    const assetCall = calls.find((c) => c.url.includes("/api/assets/") && c.method === "PUT");
    expect(assetCall).toMatchObject({
      url: "./api/assets/floor-upper.svg",
      method: "PUT"
    });

    await waitFor(() => {
      expect(screen.getByTestId("base-layer-image").getAttribute("src")).toBe(
        "./api/assets/street-satellite.svg?v=3"
      );
    });
  });

  it("displays people, children, pets, uncertainty cues, and supports quick-adding and searching occupants", async () => {
    const { calls } = setupMockServer();
    render(<App />);

    const inspector = await screen.findByRole("complementary", {
      name: /inspector|overview|context/i
    });

    // Street Overview house card surfaces structured occupant count chips & uncertainty markers
    const house2Card = within(inspector).getByRole("button", { name: /^2 Oakwood Close/i });
    expect(within(house2Card).getByText(/^1 adult$/i)).toBeInTheDocument();
    expect(within(house2Card).getByText(/2\? children \?/i)).toBeInTheDocument();
    expect(within(house2Card).getByText(/^1 pet$/i)).toBeInTheDocument();

    // Clicking house-2 opens People, Children & Pets with confirmed adult/pet, unsure children, and collapsible former residents
    fireEvent.click(house2Card);

    const peopleSection = await within(inspector).findByRole("region", {
      name: /people, children and pets/i
    });
    expect(within(peopleSection).getByText("Arthur Vance")).toBeInTheDocument();
    expect(within(peopleSection).getByText("Kids playing in front garden")).toBeInTheDocument();
    expect(within(peopleSection).getByText("Pippin")).toBeInTheDocument();
    expect(within(peopleSection).getByText(/Former residents & pets \(1\)/i)).toBeInTheDocument();

    // Quick-add an unsure unnamed pet directly from View mode
    fireEvent.click(within(peopleSection).getByRole("button", { name: "+ Pet" }));

    // Saving immediately without name/description/species shows clear validation error
    fireEvent.click(within(inspector).getByRole("button", { name: /^Save$/i }));
    expect(
      await within(inspector).findByText(/needs at least a Name, Description, or Role\/Species/i)
    ).toBeInTheDocument();

    // Fill in an unsure unnamed pet cue and switch certainty to Unsure
    const descInputs = within(inspector).getAllByLabelText(/Description \/ Cue/i);
    const lastDesc = descInputs[descInputs.length - 1] as HTMLInputElement;
    fireEvent.change(lastDesc, { target: { value: "Small ginger cat seen on fence" } });

    const unsureRadios = within(inspector).getAllByRole("radio", { name: /Unsure/i });
    fireEvent.click(unsureRadios[unsureRadios.length - 1]);

    fireEvent.click(within(inspector).getByRole("button", { name: /^Save$/i }));

    await waitFor(() => {
      const putCall = calls.find(
        (c) => c.method === "PUT" && c.url.includes("/api/entities/houses/house-2")
      );
      expect(putCall).toBeDefined();
      const body = (putCall?.body ?? {}) as {
        occupants?: Array<{ kind: string; description?: string; confidence: string }>;
      };
      expect(
        body.occupants?.some(
          (o) =>
            o.kind === "pet" &&
            o.description === "Small ginger cat seen on fence" &&
            o.confidence === "unsure"
        )
      ).toBe(true);
    });

    // Global SearchPalette (Ctrl+K) matches unnamed occupant descriptions and pet breeds
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const searchInput = await screen.findByRole("searchbox", { name: /search/i });
    fireEvent.change(searchInput, { target: { value: "silver estate car" } });
    expect(
      within(searchInput.closest("dialog")!).getByRole("button", { name: /12 Oakwood Close/i })
    ).toBeInTheDocument();
  });
});
