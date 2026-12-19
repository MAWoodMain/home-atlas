import { useCallback, useEffect, useMemo, useState } from "react";
import {
  computeRoofPeelState,
  type Entity,
  type EntityPosition,
  type LayerAnchor,
  type ViewportState
} from "@home-atlas/shared";
import { FloorSwitcher, type FloorOverride } from "./components/FloorSwitcher.js";
import {
  getHomeViewport,
  getStreetViewport,
  SpatialCanvas
} from "./components/SpatialCanvas.js";
import { useAtlasData } from "./hooks/useAtlasData.js";

const DEFAULT_HOME_ANCHOR: LayerAnchor = {
  x: 0.5,
  y: 0.5,
  width: 0.14,
  height: 0.14,
  rotationDeg: 0
};

export function App() {
  const {
    bootstrap,
    loading,
    error,
    externalUpdatePending,
    reload,
    saveEntity
  } = useAtlasData();

  const [activeVariantId, setActiveVariantId] = useState<string>("");
  const [activeFloorId, setActiveFloorId] = useState<string | null>(null);
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [viewport, setViewport] = useState<ViewportState>(() => getStreetViewport());
  const [floorOverride, setFloorOverride] = useState<FloorOverride>("auto");

  const baseLayer = useMemo(() => {
    if (!bootstrap) return null;
    return (
      bootstrap.layers.find((l) => l.id === bootstrap.manifest.defaultLayerId) ??
      bootstrap.layers.find((l) => l.kind === "base") ??
      bootstrap.layers[0] ??
      null
    );
  }, [bootstrap]);

  const interiorLayers = useMemo(() => {
    if (!bootstrap) return [];
    return bootstrap.layers
      .filter((l) => l.levelGroup === "interior")
      .sort((a, b) => (b.floorOrder ?? 0) - (a.floorOrder ?? 0));
  }, [bootstrap]);

  useEffect(() => {
    if (!baseLayer) return;
    setActiveVariantId((prev) => {
      if (prev && baseLayer.variants?.some((v) => v.id === prev)) return prev;
      return baseLayer.defaultVariantId ?? baseLayer.variants?.[0]?.id ?? "";
    });
  }, [baseLayer]);

  useEffect(() => {
    if (interiorLayers.length === 0) return;
    setActiveFloorId((prev) => {
      if (prev && interiorLayers.some((l) => l.id === prev)) return prev;
      const preferred =
        interiorLayers.find((l) => l.defaultOnZoomIn) ?? interiorLayers[0];
      return preferred?.id ?? null;
    });
  }, [interiorLayers]);

  const homeAnchor = useMemo(() => {
    const active = interiorLayers.find((l) => l.id === activeFloorId);
    return (
      active?.anchor ??
      interiorLayers.find((l) => l.anchor)?.anchor ??
      DEFAULT_HOME_ANCHOR
    );
  }, [interiorLayers, activeFloorId]);

  const peelState = useMemo(() => {
    if (!bootstrap || !baseLayer) {
      return {
        peelProgress: 0,
        roofOpacity: 1,
        interiorOpacity: 0,
        isInteriorContext: false,
        isHomeFocused: false
      };
    }
    return computeRoofPeelState(
      viewport,
      baseLayer.dimensions,
      homeAnchor,
      bootstrap.manifest.zoomTransitions
    );
  }, [bootstrap, baseLayer, viewport, homeAnchor]);

  const handleViewportChange = useCallback(
    (next: ViewportState) => {
      setViewport(next);
      if (bootstrap && baseLayer) {
        const nextPeel = computeRoofPeelState(
          next,
          baseLayer.dimensions,
          homeAnchor,
          bootstrap.manifest.zoomTransitions
        );
        if (!nextPeel.isHomeFocused || nextPeel.peelProgress <= 0.05) {
          setFloorOverride("auto");
        }
      }
    },
    [bootstrap, baseLayer, homeAnchor]
  );

  const handleZoomStreet = useCallback(() => {
    setFloorOverride("auto");
    setViewport(getStreetViewport());
  }, []);

  const handleZoomHome = useCallback(() => {
    if (!bootstrap) return;
    setFloorOverride("auto");
    setViewport(getHomeViewport(bootstrap));
  }, [bootstrap]);

  const handleMoveEntityPin = useCallback(
    (entity: Entity, newPos: EntityPosition) => {
      void saveEntity(entity.collection, {
        ...entity,
        position: newPos
      });
    },
    [saveEntity]
  );

  const selectedEntity = useMemo(() => {
    if (!bootstrap || !selectedEntityId) return null;
    for (const list of Object.values(bootstrap.entities)) {
      const found = list.find((e) => e.id === selectedEntityId);
      if (found) return found;
    }
    return null;
  }, [bootstrap, selectedEntityId]);

  if (loading && !bootstrap) {
    return (
      <main className="atlas-loading">
        <p>Loading Home Atlas…</p>
      </main>
    );
  }

  if (error && !bootstrap) {
    return (
      <main className="atlas-error">
        <div>
          <p>Could not load Home Atlas: {error}</p>
          <button type="button" className="atlas-btn" onClick={() => void reload()}>
            Retry
          </button>
        </div>
      </main>
    );
  }

  if (!bootstrap || !baseLayer) {
    return (
      <main className="atlas-error">
        <p>No map layers configured.</p>
      </main>
    );
  }

  const variants = baseLayer.variants ?? [];

  return (
    <main className="atlas-shell">
      <header className="atlas-topbar">
        <div className="atlas-title-pill">
          <strong>{bootstrap.manifest.title}</strong>
          {bootstrap.manifest.subtitle && <span>{bootstrap.manifest.subtitle}</span>}
        </div>

        <div className="atlas-toolbar" role="toolbar" aria-label="Map controls">
          {variants.length > 0 && (
            <div className="atlas-toolbar-group" role="group" aria-label="Base layer">
              {variants.map((variant) => (
                <button
                  key={variant.id}
                  type="button"
                  className="atlas-btn"
                  aria-pressed={activeVariantId === variant.id}
                  onClick={() => setActiveVariantId(variant.id)}
                >
                  {variant.label}
                </button>
              ))}
            </div>
          )}

          {variants.length > 0 && (
            <span className="atlas-toolbar-sep" role="separator" aria-orientation="vertical" />
          )}

          <div className="atlas-toolbar-group" role="group" aria-label="Zoom presets">
            <button type="button" className="atlas-btn" onClick={handleZoomStreet}>
              Street
            </button>
            <button type="button" className="atlas-btn" onClick={handleZoomHome}>
              My House
            </button>
          </div>
        </div>
      </header>

      <SpatialCanvas
        bootstrap={bootstrap}
        activeVariantId={activeVariantId}
        activeFloorId={activeFloorId}
        onActiveFloorChange={setActiveFloorId}
        selectedEntityId={selectedEntityId}
        onSelectEntity={(entity) => setSelectedEntityId(entity?.id ?? null)}
        editMode={false}
        onMoveEntityPin={handleMoveEntityPin}
        viewport={viewport}
        onViewportChange={handleViewportChange}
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
        onSelectFloor={(floorId) => {
          setActiveFloorId(floorId);
          setFloorOverride(floorId);
        }}
      />

      {(selectedEntity || externalUpdatePending) && (
        <div className="atlas-status-pill" role="status">
          {selectedEntity && <span>{selectedEntity.title}</span>}
          {externalUpdatePending && (
            <button type="button" className="atlas-btn" onClick={() => void reload()}>
              Reload updates
            </button>
          )}
        </div>
      )}
    </main>
  );
}

export default App;
