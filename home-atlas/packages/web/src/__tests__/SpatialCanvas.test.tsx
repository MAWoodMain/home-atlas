// @vitest-environment jsdom
import "../setupTests.js";
import React, { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeRoofPeelState,
  type BootstrapPayload,
  type Entity,
  type EntityPosition,
  type ViewportState
} from "@home-atlas/shared";
import { SpatialCanvas } from "../components/SpatialCanvas.js";
import { FloorSwitcher, type FloorOverride } from "../components/FloorSwitcher.js";

function makeTestBootstrap(): BootstrapPayload {
  return {
    manifest: {
      version: 1,
      title: "14 Oakwood Close — Home Atlas",
      defaultLayerId: "street",
      homeEntityId: "house-14",
      zoomTransitions: {
        peelStartScale: 2.8,
        peelFullScale: 4.2
      },
      layers: ["layers/street.json", "layers/floor-upper.json", "layers/floor-ground.json"],
      collections: []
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
          id: "house-14",
          collection: "houses",
          title: "14 Oakwood Close (Home)",
          shortLabel: "No. 14",
          isHome: true,
          layerId: "street",
          position: { x: 0.525, y: 0.74 },
          category: "home",
          tags: ["home"],
          fields: {},
          updatedAt: "2026-12-19T12:00:00Z"
        },
        {
          id: "house-2",
          collection: "houses",
          title: "2 Oakwood Close",
          shortLabel: "No. 2",
          layerId: "street",
          position: { x: 0.15, y: 0.26 },
          category: "neighbour",
          tags: ["neighbour"],
          fields: {},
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
          tags: [],
          fields: {},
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
          tags: [],
          fields: {},
          updatedAt: "2026-12-19T12:00:00Z"
        }
      ]
    },
    capabilities: { writable: true, haConnected: false },
    warnings: []
  };
}

function TestHarness({
  initialViewport = { scale: 1, centerX: 0.5, centerY: 0.5 },
  initialVariant = "satellite",
  editMode = false,
  onSelectEntity = vi.fn(),
  onMoveEntityPin = vi.fn()
}: {
  initialViewport?: ViewportState;
  initialVariant?: string;
  editMode?: boolean;
  onSelectEntity?: (entity: Entity | null) => void;
  onMoveEntityPin?: (entity: Entity, pos: EntityPosition) => void;
}) {
  const bootstrap = makeTestBootstrap();
  const [variantId, setVariantId] = useState(initialVariant);
  const [viewport, setViewport] = useState<ViewportState>(initialViewport);
  const [activeFloorId, setActiveFloorId] = useState<string | null>("floor-upper");
  const [floorOverride, setFloorOverride] = useState<FloorOverride>("auto");

  const homeAnchor = bootstrap.layers.find((l) => l.id === "floor-upper")!.anchor!;
  const baseLayer = bootstrap.layers[0];
  const peelState = computeRoofPeelState(
    viewport,
    baseLayer.dimensions,
    homeAnchor,
    bootstrap.manifest.zoomTransitions
  );

  return (
    <div>
      <button type="button" onClick={() => setVariantId("map")}>
        Switch to Map
      </button>
      <SpatialCanvas
        bootstrap={bootstrap}
        activeVariantId={variantId}
        activeFloorId={activeFloorId}
        onActiveFloorChange={setActiveFloorId}
        selectedEntityId={null}
        onSelectEntity={onSelectEntity}
        editMode={editMode}
        onMoveEntityPin={onMoveEntityPin}
        viewport={viewport}
        onViewportChange={setViewport}
        peelState={peelState}
        floorOverride={floorOverride}
        onFloorOverrideChange={setFloorOverride}
      />
      <FloorSwitcher
        layers={bootstrap.layers}
        activeFloorId={activeFloorId}
        floorOverride={floorOverride}
        peelProgress={peelState.peelProgress}
        onSelectRoof={() => setFloorOverride("roof")}
        onSelectFloor={(id) => {
          setActiveFloorId(id);
          setFloorOverride(id);
        }}
      />
    </div>
  );
}

describe("SpatialCanvas & FloorSwitcher", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders the base street image and switches src when Satellite/Map variant toggles", () => {
    render(<TestHarness />);
    const baseImg = screen.getByTestId("base-layer-image") as HTMLImageElement;
    expect(baseImg.getAttribute("src")).toBe("./api/assets/street-satellite.svg");

    fireEvent.click(screen.getByRole("button", { name: "Switch to Map" }));
    expect(baseImg.getAttribute("src")).toBe("./api/assets/street-map.svg");
  });

  it("renders entity pins and invokes onSelectEntity on click", () => {
    const onSelect = vi.fn();
    render(<TestHarness onSelectEntity={onSelect} />);

    const homePin = screen.getByRole("button", { name: /14 Oakwood Close/i });
    fireEvent.click(homePin);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].id).toBe("house-14");
  });

  it("zooming into Home crosses peelStartScale, renders Upper Floor overlay, and lets FloorSwitcher switch to Ground Floor", () => {
    render(
      <TestHarness
        initialViewport={{ scale: 3.6, centerX: 0.525, centerY: 0.74 }}
      />
    );

    const floorOverlay = screen.getByTestId("interior-floor-overlay");
    expect(Number(floorOverlay.style.opacity)).toBeGreaterThan(0);
    expect(floorOverlay).toHaveAttribute("data-peeled", "true");

    const floorImg = screen.getByTestId("interior-floor-image") as HTMLImageElement;
    expect(floorImg.getAttribute("src")).toBe("./api/assets/floor-upper.svg");
    expect(screen.getByRole("button", { name: /Master Bedroom/i })).toBeInTheDocument();

    const switcher = screen.getByRole("toolbar", { name: /floor/i });
    expect(switcher).toBeInTheDocument();

    const groundBtn = screen.getByRole("button", { name: /Ground/i });
    fireEvent.click(groundBtn);

    expect(floorImg.getAttribute("src")).toBe("./api/assets/floor-ground.svg");
    expect(Number(floorOverlay.style.opacity)).toBe(1);
    expect(screen.getByRole("button", { name: /Kitchen/i })).toBeInTheDocument();
  });

  it("Review Focus #4: zooming past peelFullScale centered away from Home keeps floor overlay and FloorSwitcher hidden", () => {
    render(
      <TestHarness
        initialViewport={{ scale: 4.8, centerX: 0.15, centerY: 0.26 }}
      />
    );

    const floorOverlay = screen.getByTestId("interior-floor-overlay");
    expect(Number(floorOverlay.style.opacity)).toBe(0);
    expect(floorOverlay).toHaveAttribute("data-peeled", "false");
    expect(screen.queryByRole("toolbar", { name: /floor/i })).not.toBeInTheDocument();
  });

  it("invokes onMoveEntityPin with clamped normalized coordinates when dragging a pin in editMode", () => {
    const onMovePin = vi.fn();
    render(<TestHarness editMode={true} onMoveEntityPin={onMovePin} />);

    const homePin = screen.getByRole("button", { name: /14 Oakwood Close/i });
    fireEvent.pointerDown(homePin, { pointerId: 1, clientX: 420, clientY: 444, button: 0 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 460, clientY: 414 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 460, clientY: 414 });

    expect(onMovePin).toHaveBeenCalledTimes(1);
    const [movedEntity, nextPos] = onMovePin.mock.calls[0];
    expect(movedEntity.id).toBe("house-14");
    expect(nextPos.x).toBeGreaterThan(0.525);
    expect(nextPos.y).toBeLessThan(0.74);
    expect(nextPos.x).toBeGreaterThanOrEqual(0);
    expect(nextPos.x).toBeLessThanOrEqual(1);
    expect(nextPos.y).toBeGreaterThanOrEqual(0);
    expect(nextPos.y).toBeLessThanOrEqual(1);

    // Dragging way past edges clamps to [0, 1]
    onMovePin.mockClear();
    fireEvent.pointerDown(homePin, { pointerId: 2, clientX: 420, clientY: 444, button: 0 });
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 5000, clientY: -5000 });
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 5000, clientY: -5000 });

    expect(onMovePin).toHaveBeenCalledTimes(1);
    const [, clampedPos] = onMovePin.mock.calls[0];
    expect(clampedPos.x).toBe(1);
    expect(clampedPos.y).toBe(0);
  });

  it("allows Roof button to hide interior floor while zoomed in, and supports wheel zoom, pointer pan, and polygon overlays", () => {
    const bootstrap = makeTestBootstrap();
    bootstrap.entities.houses[0] = {
      ...bootstrap.entities.houses[0],
      polygon: [
        { x: 0.45, y: 0.67 },
        { x: 0.6, y: 0.67 },
        { x: 0.6, y: 0.81 },
        { x: 0.45, y: 0.81 }
      ]
    };

    const onSelect = vi.fn();

    function PolygonAndGestureHarness() {
      const [viewport, setViewport] = useState<ViewportState>({
        scale: 3.8,
        centerX: 0.525,
        centerY: 0.74
      });
      const [activeFloorId, setActiveFloorId] = useState<string | null>("floor-upper");
      const [floorOverride, setFloorOverride] = useState<FloorOverride>("auto");

      const homeAnchor = bootstrap.layers.find((l) => l.id === "floor-upper")!.anchor!;
      const peelState = computeRoofPeelState(
        viewport,
        bootstrap.layers[0].dimensions,
        homeAnchor,
        bootstrap.manifest.zoomTransitions
      );

      return (
        <div>
          <span data-testid="vp-readout">
            {viewport.scale.toFixed(2)},{viewport.centerX.toFixed(3)},{viewport.centerY.toFixed(3)}
          </span>
          <SpatialCanvas
            bootstrap={bootstrap}
            activeVariantId="satellite"
            activeFloorId={activeFloorId}
            onActiveFloorChange={setActiveFloorId}
            selectedEntityId={null}
            onSelectEntity={onSelect}
            editMode={false}
            viewport={viewport}
            onViewportChange={setViewport}
            peelState={peelState}
            floorOverride={floorOverride}
            onFloorOverrideChange={setFloorOverride}
          />
          <FloorSwitcher
            layers={bootstrap.layers}
            activeFloorId={activeFloorId}
            floorOverride={floorOverride}
            peelProgress={peelState.peelProgress}
            onSelectRoof={() => setFloorOverride("roof")}
            onSelectFloor={(id) => {
              setActiveFloorId(id);
              setFloorOverride(id);
            }}
          />
        </div>
      );
    }

    render(<PolygonAndGestureHarness />);

    // Click Roof while zoomed in -> hides interior floor, exposes street polygon
    fireEvent.click(screen.getByRole("button", { name: "Roof" }));
    const floorOverlay = screen.getByTestId("interior-floor-overlay");
    expect(Number(floorOverlay.style.opacity)).toBe(0);
    expect(floorOverlay).toHaveAttribute("data-peeled", "false");

    const polyShape = document.querySelector("polygon.spatial-polygon-shape");
    expect(polyShape).not.toBeNull();
    fireEvent.click(polyShape!);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].id).toBe("house-14");

    // Wheel zoom out updates scale
    const canvas = screen.getByTestId("spatial-canvas");
    const beforeWheel = screen.getByTestId("vp-readout").textContent!;
    fireEvent.wheel(canvas, { deltaY: 120, clientX: 400, clientY: 300 });
    const afterWheel = screen.getByTestId("vp-readout").textContent!;
    expect(afterWheel).not.toBe(beforeWheel);

    // Pointer pan updates centerX / centerY
    fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 300, clientY: 300, button: 0 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 360, clientY: 260 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 360, clientY: 260 });
    const afterPan = screen.getByTestId("vp-readout").textContent!;
    expect(afterPan).not.toBe(afterWheel);
  });
});
