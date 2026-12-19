// @vitest-environment jsdom
import "../setupTests.js";
import React, { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeRoofPeelState,
  type BootstrapPayload,
  type Entity,
  type EntityPosition,
  type ViewportState
} from "@home-atlas/shared";
import { SpatialCanvas, type SpatialCanvasHandle } from "../components/SpatialCanvas.js";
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
        isHomeFocused={peelState.isHomeFocused}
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
    const masterPin = screen.getByRole("button", { name: /Master Bedroom/i });
    expect(masterPin).toBeInTheDocument();
    expect(masterPin).toHaveAttribute("data-interior", "true");
    expect(masterPin).toHaveAttribute("data-collection", "rooms");
    expect(Number(masterPin.style.getPropertyValue("--pin-inv-scale"))).toBeCloseTo(1 / 3.6, 5);
    expect(masterPin.style.getPropertyValue("--pin-rot")).toBe("-15deg");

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
            isHomeFocused={peelState.isHomeFocused}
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

  it("applies inverse rotation when dragging an interior pin on a rotated child floor layer", () => {
    const bootstrap = makeTestBootstrap();
    bootstrap.layers = bootstrap.layers.map((layer) =>
      layer.id === "floor-upper"
        ? {
            ...layer,
            anchor: { x: 0.525, y: 0.74, width: 0.14, height: 0.14, rotationDeg: 90 }
          }
        : layer
    );

    const onMovePin = vi.fn();
    const viewport: ViewportState = { scale: 5, centerX: 0.525, centerY: 0.74 };
    const peelState = computeRoofPeelState(
      viewport,
      bootstrap.layers[0].dimensions,
      bootstrap.layers[1].anchor!,
      bootstrap.manifest.zoomTransitions
    );

    render(
      <SpatialCanvas
        bootstrap={bootstrap}
        activeVariantId="satellite"
        activeFloorId="floor-upper"
        selectedEntityId={null}
        onSelectEntity={vi.fn()}
        editMode={true}
        onMoveEntityPin={onMovePin}
        viewport={viewport}
        onViewportChange={vi.fn()}
        peelState={peelState}
        floorOverride="auto"
      />
    );

    const masterPin = screen.getByRole("button", { name: /Master Bedroom/i });
    // Anchor width = 0.14 * 800 = 112px, height = 0.14 * 600 = 84px, scale = 5.
    // Drag screen delta: dxScreen = +56px, dyScreen = +112px => stage dx = +11.2, dy = +22.4.
    // With +90 deg floor rotation, inverse rotation (-90 deg) maps:
    //   localDx = +22.4 => dxNorm = 22.4 / 112 = +0.2
    //   localDy = -11.2 => dyNorm = -11.2 / 84 = -0.133333...
    fireEvent.pointerDown(masterPin, { pointerId: 7, clientX: 400, clientY: 300, button: 0 });
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 456, clientY: 412 });
    fireEvent.pointerUp(window, { pointerId: 7, clientX: 456, clientY: 412 });

    expect(onMovePin).toHaveBeenCalledTimes(1);
    const [movedEntity, nextPos] = onMovePin.mock.calls[0];
    expect(movedEntity.id).toBe("room-master-bedroom");
    expect(nextPos.x).toBeCloseTo(0.269 + 0.2, 5);
    expect(nextPos.y).toBeCloseTo(0.292 - 11.2 / 84, 5);
  });

  it("aborts pin drag on pointercancel without calling onMoveEntityPin and does not swallow later clicks", () => {
    const onMovePin = vi.fn();
    const onSelect = vi.fn();
    render(
      <TestHarness
        editMode={true}
        onMoveEntityPin={onMovePin}
        onSelectEntity={onSelect}
      />
    );

    const homePin = screen.getByRole("button", { name: /14 Oakwood Close/i });

    // 1. pointercancel aborts drag without committing
    fireEvent.pointerDown(homePin, { pointerId: 1, clientX: 420, clientY: 444, button: 0 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 480, clientY: 390 });
    expect(homePin.style.left).not.toBe("52.5%");

    fireEvent.pointerCancel(window, { pointerId: 1, clientX: 480, clientY: 390 });
    expect(onMovePin).not.toHaveBeenCalled();
    expect(homePin.style.left).toBe("52.5%");
    expect(homePin.style.top).toBe("74%");

    // 2. Dragging and releasing off-button (no click event) must not swallow a later click
    fireEvent.pointerDown(homePin, { pointerId: 2, clientX: 420, clientY: 444, button: 0 });
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 450, clientY: 420 });
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 450, clientY: 420 });
    expect(onMovePin).toHaveBeenCalledTimes(1);

    // Later normal click (pointerdown -> pointerup -> click) succeeds
    fireEvent.pointerDown(homePin, { pointerId: 3, clientX: 450, clientY: 420, button: 0 });
    fireEvent.pointerUp(homePin, { pointerId: 3, clientX: 450, clientY: 420 });
    fireEvent.click(homePin);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].id).toBe("house-14");
  });

  it("preserves world coordinate under cursor on wheel zoom (including DOM_DELTA_LINE) and pans with exact direction/magnitude", () => {
    const bootstrap = makeTestBootstrap();
    const onViewportChangeSpy = vi.fn();

    function ControlledGestureHarness() {
      const [viewport, setViewport] = useState<ViewportState>({
        scale: 2,
        centerX: 0.5,
        centerY: 0.5
      });
      const peelState = computeRoofPeelState(
        viewport,
        bootstrap.layers[0].dimensions,
        bootstrap.layers[1].anchor!,
        bootstrap.manifest.zoomTransitions
      );

      return (
        <SpatialCanvas
          bootstrap={bootstrap}
          activeVariantId="satellite"
          activeFloorId="floor-upper"
          selectedEntityId={null}
          onSelectEntity={vi.fn()}
          editMode={false}
          viewport={viewport}
          onViewportChange={(next) => {
            onViewportChangeSpy(next);
            setViewport(next);
          }}
          peelState={peelState}
          floorOverride="auto"
        />
      );
    }

    render(<ControlledGestureHarness />);

    const canvas = screen.getByTestId("spatial-canvas");
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({})
    });

    // Cursor at (600, 150) over 800x600 canvas at scale=2, center=(0.5, 0.5):
    // curTx = 400 - 0.5*800*2 = -400, curTy = 300 - 0.5*600*2 = -300
    // worldX = (600 - (-400)) / (800*2) = 0.625
    // worldY = (150 - (-300)) / (600*2) = 0.375
    fireEvent.wheel(canvas, { deltaY: -120, deltaMode: 0, clientX: 600, clientY: 150 });
    expect(onViewportChangeSpy).toHaveBeenCalledTimes(1);

    const afterZoom = onViewportChangeSpy.mock.calls[0][0] as ViewportState;
    expect(afterZoom.scale).toBeGreaterThan(2);
    const nextTx = 400 - afterZoom.centerX * 800 * afterZoom.scale;
    const nextTy = 300 - afterZoom.centerY * 600 * afterZoom.scale;
    expect((600 - nextTx) / (800 * afterZoom.scale)).toBeCloseTo(0.625, 5);
    expect((150 - nextTy) / (600 * afterZoom.scale)).toBeCloseTo(0.375, 5);

    // Rapid second wheel in DOM_DELTA_LINE (-3 lines => -72 px) accumulates on top of afterZoom
    fireEvent.wheel(canvas, { deltaY: -3, deltaMode: 1, clientX: 600, clientY: 150 });
    expect(onViewportChangeSpy).toHaveBeenCalledTimes(2);
    const afterLineZoom = onViewportChangeSpy.mock.calls[1][0] as ViewportState;
    expect(afterLineZoom.scale).toBeCloseTo(afterZoom.scale * Math.pow(1.0018, 72), 5);

    // Rapid two-step pointer pan accumulates synchronously from viewportRef.current
    onViewportChangeSpy.mockClear();
    const scaleNow = afterLineZoom.scale;
    fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 400, clientY: 300, button: 0 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 480, clientY: 360 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 560, clientY: 420 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 560, clientY: 420 });

    expect(onViewportChangeSpy).toHaveBeenCalledTimes(2);
    const finalPan = onViewportChangeSpy.mock.calls[1][0] as ViewportState;
    expect(finalPan.centerX).toBeCloseTo(afterLineZoom.centerX - 160 / (800 * scaleNow), 5);
    expect(finalPan.centerY).toBeCloseTo(afterLineZoom.centerY - 120 / (600 * scaleNow), 5);
  });

  it("keeps FloorSwitcher hidden when isHomeFocused is false even if floorOverride !== 'auto'", () => {
    const bootstrap = makeTestBootstrap();
    const { rerender } = render(
      <FloorSwitcher
        layers={bootstrap.layers}
        activeFloorId="floor-ground"
        floorOverride="floor-ground"
        peelProgress={1}
        isHomeFocused={false}
        onSelectRoof={vi.fn()}
        onSelectFloor={vi.fn()}
      />
    );

    expect(screen.queryByRole("toolbar", { name: /floor/i })).not.toBeInTheDocument();

    rerender(
      <FloorSwitcher
        layers={bootstrap.layers}
        activeFloorId="floor-ground"
        floorOverride="floor-ground"
        peelProgress={1}
        isHomeFocused={true}
        onSelectRoof={vi.fn()}
        onSelectFloor={vi.fn()}
      />
    );

    expect(screen.getByRole("toolbar", { name: /floor/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Ground/i })).toHaveAttribute("aria-pressed", "true");
  });

  it("supports zoomToHome() and zoomToStreet() imperative handle methods", () => {
    const bootstrap = makeTestBootstrap();
    const canvasRef = React.createRef<SpatialCanvasHandle>();

    function ImperativeHarness() {
      const [viewport, setViewport] = useState<ViewportState>({
        scale: 1,
        centerX: 0.5,
        centerY: 0.5
      });
      const [floorOverride, setFloorOverride] = useState<FloorOverride>("roof");
      const peelState = computeRoofPeelState(
        viewport,
        bootstrap.layers[0].dimensions,
        bootstrap.layers[1].anchor!,
        bootstrap.manifest.zoomTransitions
      );

      return (
        <div>
          <span data-testid="imperative-vp">
            {viewport.scale},{viewport.centerX},{viewport.centerY},{floorOverride}
          </span>
          <SpatialCanvas
            ref={canvasRef}
            bootstrap={bootstrap}
            activeVariantId="satellite"
            activeFloorId="floor-upper"
            selectedEntityId={null}
            onSelectEntity={vi.fn()}
            editMode={false}
            viewport={viewport}
            onViewportChange={setViewport}
            peelState={peelState}
            floorOverride={floorOverride}
            onFloorOverrideChange={setFloorOverride}
          />
        </div>
      );
    }

    render(<ImperativeHarness />);
    expect(screen.getByTestId("imperative-vp").textContent).toBe("1,0.5,0.5,roof");
    const homePin = screen.getByRole("button", { name: /14 Oakwood Close/i });
    expect(homePin).toHaveAttribute("data-interior", "false");
    expect(Number(homePin.style.getPropertyValue("--pin-inv-scale"))).toBeCloseTo(1, 5);

    act(() => {
      canvasRef.current?.zoomToHome();
    });
    expect(screen.getByTestId("imperative-vp").textContent).toBe("4.8,0.525,0.74,auto");
    const floorOverlay = screen.getByTestId("interior-floor-overlay");
    expect(Number(floorOverlay.style.opacity)).toBe(1);
    expect(Number(screen.getByTestId("roof-focus-vignette").style.opacity)).toBeCloseTo(0.18, 5);
    const masterPinZoomed = screen.getByRole("button", { name: /Master Bedroom/i });
    expect(Number(masterPinZoomed.style.getPropertyValue("--pin-inv-scale"))).toBeCloseTo(
      1 / 4.8,
      5
    );

    act(() => {
      canvasRef.current?.zoomToStreet();
    });
    expect(screen.getByTestId("imperative-vp").textContent).toBe("1,0.5,0.5,auto");
    expect(Number(floorOverlay.style.opacity)).toBe(0);
    expect(Number(screen.getByTestId("roof-focus-vignette").style.opacity)).toBe(0);
  });

  it("scales zoomToHome() dynamically for small house footprints and raises wheel maxScale accordingly", () => {
    const bootstrap = makeTestBootstrap();
    const smallAnchor = { x: 0.48, y: 0.62, width: 0.0529, height: 0.0389, rotationDeg: 0 };
    bootstrap.layers = bootstrap.layers.map((layer) =>
      layer.levelGroup === "interior" ? { ...layer, anchor: smallAnchor } : layer
    );

    const canvasRef = React.createRef<SpatialCanvasHandle>();

    function SmallHouseHarness() {
      const [viewport, setViewport] = useState<ViewportState>({
        scale: 1,
        centerX: 0.5,
        centerY: 0.5
      });
      const [floorOverride, setFloorOverride] = useState<FloorOverride>("auto");
      const peelState = computeRoofPeelState(
        viewport,
        bootstrap.layers[0].dimensions,
        smallAnchor,
        bootstrap.manifest.zoomTransitions
      );

      return (
        <div>
          <span data-testid="small-vp-scale">{viewport.scale.toFixed(4)}</span>
          <SpatialCanvas
            ref={canvasRef}
            bootstrap={bootstrap}
            activeVariantId="satellite"
            activeFloorId="floor-upper"
            selectedEntityId={null}
            onSelectEntity={vi.fn()}
            editMode={false}
            viewport={viewport}
            onViewportChange={setViewport}
            peelState={peelState}
            floorOverride={floorOverride}
            onFloorOverrideChange={setFloorOverride}
          />
        </div>
      );
    }

    render(<SmallHouseHarness />);

    act(() => {
      canvasRef.current?.zoomToHome();
    });

    const zoomedScale = Number(screen.getByTestId("small-vp-scale").textContent);
    const expectedFitScale = 0.46 / 0.0529;
    expect(zoomedScale).toBeGreaterThan(7.5);
    expect(zoomedScale).toBeCloseTo(expectedFitScale, 4);

    // Wheel zoom in repeatedly can exceed the old hardcoded max of 12 up to dynamic maxScale (17)
    const canvas = screen.getByTestId("spatial-canvas");
    for (let i = 0; i < 12; i += 1) {
      fireEvent.wheel(canvas, { deltaY: -250, deltaMode: 0, clientX: 400, clientY: 300 });
    }
    const maxZoomedScale = Number(screen.getByTestId("small-vp-scale").textContent);
    expect(maxZoomedScale).toBeGreaterThan(12);
    expect(maxZoomedScale).toBeCloseTo(17, 4);
  });

  it("passes { programmatic: true } during rAF animateToViewport frames and cancels rAF on external viewport updates", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36"
    );

    let nowMs = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => nowMs);

    let nextRafId = 1;
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb: FrameRequestCallback) => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      });
    const cancelRafSpy = vi
      .spyOn(window, "cancelAnimationFrame")
      .mockImplementation((id: number) => {
        rafCallbacks.delete(id);
      });

    const bootstrap = makeTestBootstrap();
    const canvasRef = React.createRef<SpatialCanvasHandle>();
    const onViewportChangeSpy = vi.fn();
    let setExternalViewport!: React.Dispatch<React.SetStateAction<ViewportState>>;

    function RafHarness() {
      const [viewport, setViewport] = useState<ViewportState>({
        scale: 1,
        centerX: 0.5,
        centerY: 0.5
      });
      setExternalViewport = setViewport;
      const peelState = computeRoofPeelState(
        viewport,
        bootstrap.layers[0].dimensions,
        bootstrap.layers[1].anchor!,
        bootstrap.manifest.zoomTransitions
      );

      return (
        <SpatialCanvas
          ref={canvasRef}
          bootstrap={bootstrap}
          activeVariantId="satellite"
          activeFloorId="floor-ground"
          selectedEntityId={null}
          onSelectEntity={vi.fn()}
          editMode={false}
          viewport={viewport}
          onViewportChange={(next, meta) => {
            onViewportChangeSpy(next, meta);
            setViewport(next);
          }}
          peelState={peelState}
          floorOverride="floor-ground"
        />
      );
    }

    render(<RafHarness />);

    const target: ViewportState = { scale: 4.8, centerX: 0.525, centerY: 0.74 };
    act(() => {
      canvasRef.current?.animateToViewport(target, 400);
    });

    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(1);

    // Frame 1 (mid-flight, t = 50 / 400 = 0.125): must pass { programmatic: true }
    const [[firstId, firstCb]] = Array.from(rafCallbacks.entries());
    rafCallbacks.delete(firstId);
    nowMs = 1050;
    act(() => {
      firstCb(nowMs);
    });

    expect(onViewportChangeSpy).toHaveBeenCalledTimes(1);
    const [frame1Vp, frame1Meta] = onViewportChangeSpy.mock.calls[0] as [
      ViewportState,
      { programmatic?: boolean } | undefined
    ];
    expect(frame1Vp.scale).toBeGreaterThan(1);
    expect(frame1Vp.scale).toBeLessThan(target.scale);
    expect(frame1Meta).toEqual({ programmatic: true });
    expect(rafCallbacks.size).toBe(1);
    expect(cancelRafSpy).not.toHaveBeenCalled();

    // External viewport prop update that differs from last emitted frame cancels in-flight rAF
    act(() => {
      setExternalViewport({ scale: 2.2, centerX: 0.3, centerY: 0.4 });
    });
    expect(cancelRafSpy).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(0);

    // Manual wheel gesture omits programmatic: true
    onViewportChangeSpy.mockClear();
    const canvas = screen.getByTestId("spatial-canvas");
    fireEvent.wheel(canvas, { deltaY: 120, deltaMode: 0, clientX: 400, clientY: 300 });
    expect(onViewportChangeSpy).toHaveBeenCalledTimes(1);
    const [, wheelMeta] = onViewportChangeSpy.mock.calls[0] as [
      ViewportState,
      { programmatic?: boolean } | undefined
    ];
    expect(wheelMeta?.programmatic).toBeFalsy();
  });
});
