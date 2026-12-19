import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  clampNormalized,
  computeRoofPeelState,
  type BootstrapPayload,
  type Entity,
  type EntityPosition,
  type HaStateSnapshot,
  type LayerAnchor,
  type ViewportState
} from "@home-atlas/shared";
import { fetchHaStates, fetchNote } from "./api.js";
import { ContextPanel } from "./components/ContextPanel.js";
import { DataPackDialog } from "./components/DataPackDialog.js";
import { FloorSwitcher, type FloorOverride } from "./components/FloorSwitcher.js";
import { SearchPalette } from "./components/SearchPalette.js";
import {
  getDynamicZoomMetrics,
  getHomeViewport,
  getStreetViewport,
  SpatialCanvas,
  type SpatialCanvasHandle
} from "./components/SpatialCanvas.js";
import { useAtlasData } from "./hooks/useAtlasData.js";

const DEFAULT_HOME_ANCHOR: LayerAnchor = {
  x: 0.5,
  y: 0.5,
  width: 0.14,
  height: 0.14,
  rotationDeg: 0
};

const HA_POLL_INTERVAL_MS = 30_000;

function normalizeNoteKey(noteFile: string): string {
  return noteFile.trim().replace(/^\/+/, "").replace(/^notes\//, "");
}

export function getViewportForEntity(
  entity: Entity,
  bootstrap: BootstrapPayload,
  currentViewport: ViewportState
): ViewportState {
  const targetLayer = bootstrap.layers.find((l) => l.id === entity.layerId);
  const { peelStartScale } = bootstrap.manifest.zoomTransitions;

  if (targetLayer?.levelGroup === "interior" && targetLayer.anchor) {
    const anchor = targetLayer.anchor;
    let centerX = anchor.x;
    let centerY = anchor.y;
    if (entity.position) {
      const baseLayer =
        bootstrap.layers.find((l) => l.id === bootstrap.manifest.defaultLayerId) ??
        bootstrap.layers.find((l) => l.kind === "base") ??
        bootstrap.layers[0];
      const baseWidth =
        baseLayer?.dimensions.width && baseLayer.dimensions.width > 0
          ? baseLayer.dimensions.width
          : 1;
      const baseHeight =
        baseLayer?.dimensions.height && baseLayer.dimensions.height > 0
          ? baseLayer.dimensions.height
          : 1;

      const localDxPx = (entity.position.x - 0.5) * anchor.width * baseWidth;
      const localDyPx = (entity.position.y - 0.5) * anchor.height * baseHeight;
      const rad = (anchor.rotationDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const rotDxPx = localDxPx * cos - localDyPx * sin;
      const rotDyPx = localDxPx * sin + localDyPx * cos;
      const rotated = clampNormalized({
        x: anchor.x + rotDxPx / baseWidth,
        y: anchor.y + rotDyPx / baseHeight
      });
      centerX = rotated.x;
      centerY = rotated.y;
    }
    const { targetHomeScale } = getDynamicZoomMetrics(bootstrap, anchor);
    return {
      scale: Math.max(currentViewport.scale, targetHomeScale),
      centerX,
      centerY
    };
  }

  const maxStreetScale = Math.max(1, peelStartScale * 0.75);
  const streetScale =
    currentViewport.scale >= peelStartScale
      ? maxStreetScale
      : Math.max(currentViewport.scale, 1.35);

  if (entity.position) {
    return {
      scale: streetScale,
      centerX: entity.position.x,
      centerY: entity.position.y
    };
  }
  return {
    ...currentViewport,
    scale: streetScale
  };
}

export function App() {
  const [isFormDirty, setIsFormDirty] = useState(false);
  const isFormDirtyRef = useRef(false);
  isFormDirtyRef.current = isFormDirty;

  const {
    bootstrap,
    loading,
    error,
    dataVersion,
    externalUpdatePending,
    dismissExternalUpdate,
    reload,
    saveEntity,
    removeEntity,
    saveLayerAnchor
  } = useAtlasData({ isFormDirty });

  const [activeVariantId, setActiveVariantId] = useState<string>("");
  const [activeFloorId, setActiveFloorId] = useState<string | null>(null);
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [isCreatingEntity, setIsCreatingEntity] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [dataDialogOpen, setDataDialogOpen] = useState(false);
  const [viewport, setViewport] = useState<ViewportState>(() => getStreetViewport());
  const viewportRef = useRef<ViewportState>(viewport);
  viewportRef.current = viewport;
  const canvasRef = useRef<SpatialCanvasHandle | null>(null);
  const [floorOverride, setFloorOverride] = useState<FloorOverride>("auto");
  const [reloadToken, setReloadToken] = useState(0);
  const [notePreviews, setNotePreviews] = useState<Record<string, string>>({});
  const attemptedNoteFetchRef = useRef<{ version: number; keys: Set<string> }>({
    version: -1,
    keys: new Set()
  });

  const [anchorDraft, setAnchorDraft] = useState<{
    layerId: string;
    anchor: LayerAnchor;
  } | null>(null);

  const [haStates, setHaStates] = useState<Record<string, HaStateSnapshot>>({});
  const [haConnectedOverride, setHaConnectedOverride] = useState<boolean | null>(null);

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

  const activeFloor = useMemo(() => {
    if (interiorLayers.length === 0) return null;
    return (
      interiorLayers.find((l) => l.id === activeFloorId) ??
      interiorLayers.find((l) => l.defaultOnZoomIn) ??
      interiorLayers[0] ??
      null
    );
  }, [interiorLayers, activeFloorId]);

  const activeFloorAnchorOverride =
    anchorDraft && activeFloor && anchorDraft.layerId === activeFloor.id
      ? anchorDraft.anchor
      : undefined;

  const homeAnchor = useMemo(() => {
    return (
      activeFloorAnchorOverride ??
      activeFloor?.anchor ??
      interiorLayers.find((l) => l.anchor)?.anchor ??
      DEFAULT_HOME_ANCHOR
    );
  }, [activeFloor, activeFloorAnchorOverride, interiorLayers]);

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

  // Global Ctrl+K / Cmd+K shortcut for SearchPalette
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Central Home Assistant states fetch & poll
  const allHaEntityIds = useMemo(() => {
    if (!bootstrap) return [];
    const ids = new Set<string>();
    for (const list of Object.values(bootstrap.entities)) {
      for (const entity of list) {
        for (const binding of entity.haEntities ?? []) {
          ids.add(binding.entityId);
        }
      }
    }
    return Array.from(ids).sort();
  }, [bootstrap]);

  const haCapabilitiesConnected = Boolean(bootstrap?.capabilities.haConnected);

  useEffect(() => {
    if (!haCapabilitiesConnected || allHaEntityIds.length === 0) {
      setHaConnectedOverride(null);
      setHaStates({});
      return;
    }

    let cancelled = false;
    const pollStates = async () => {
      try {
        const res = await fetchHaStates(allHaEntityIds);
        if (cancelled) return;
        setHaConnectedOverride(res.connected);
        setHaStates(res.states);
      } catch {
        if (cancelled) return;
        setHaConnectedOverride(false);
      }
    };

    void pollStates();
    const timer = window.setInterval(() => {
      void pollStates();
    }, HA_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [allHaEntityIds, haCapabilitiesConnected]);

  const effectiveHaConnected =
    haConnectedOverride !== null ? haConnectedOverride : haCapabilitiesConnected;

  const handleViewportChange = useCallback(
    (next: ViewportState, meta?: { programmatic?: boolean }) => {
      setViewport(next);
      if (!meta?.programmatic && bootstrap && baseLayer) {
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
    if (canvasRef.current) {
      canvasRef.current.zoomToStreet();
      return;
    }
    setFloorOverride("auto");
    setViewport(getStreetViewport());
  }, []);

  const handleZoomHome = useCallback(() => {
    if (!bootstrap) return;
    if (canvasRef.current) {
      canvasRef.current.zoomToHome();
      return;
    }
    setFloorOverride("auto");
    setViewport(getHomeViewport(bootstrap, activeFloorAnchorOverride));
  }, [bootstrap, activeFloorAnchorOverride]);

  const handleMoveEntityPin = useCallback(
    (entity: Entity, newPos: EntityPosition) => {
      void saveEntity(entity.collection, {
        ...entity,
        position: newPos,
        updatedAt: new Date().toISOString()
      }).catch((err) => {
        console.error("Failed to save entity pin position:", err);
      });
    },
    [saveEntity]
  );

  const confirmDiscardIfDirty = useCallback((): boolean => {
    if (!isFormDirtyRef.current) return true;
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
      return window.confirm("You have unsaved changes. Discard them?");
    }
    return true;
  }, []);

  const handleSelectEntity = useCallback(
    (entity: Entity | null) => {
      if (!confirmDiscardIfDirty()) return;
      setIsCreatingEntity(false);
      setSelectedEntityId(entity?.id ?? null);
    },
    [confirmDiscardIfDirty]
  );

  const handleSelectAndPanEntity = useCallback(
    (entity: Entity) => {
      if (!bootstrap) return;
      if (!confirmDiscardIfDirty()) return;
      setIsCreatingEntity(false);
      setSelectedEntityId(entity.id);

      const targetLayer = bootstrap.layers.find((l) => l.id === entity.layerId);
      if (targetLayer?.levelGroup === "interior") {
        setActiveFloorId(targetLayer.id);
        setFloorOverride(targetLayer.id);
      } else {
        setFloorOverride("auto");
      }

      const nextViewport = getViewportForEntity(entity, bootstrap, viewportRef.current);
      if (canvasRef.current) {
        canvasRef.current.animateToViewport(nextViewport);
      } else {
        setViewport(nextViewport);
      }
    },
    [bootstrap, confirmDiscardIfDirty]
  );

  const handleReloadUpdates = useCallback(async () => {
    const payload = await reload();
    if (payload) {
      setReloadToken((prev) => prev + 1);
    }
  }, [reload]);

  const handleNoteLoaded = useCallback(
    (noteFile: string, content: string) => {
      const key = normalizeNoteKey(noteFile);
      if (!key) return;
      if (attemptedNoteFetchRef.current.version === dataVersion) {
        attemptedNoteFetchRef.current.keys.add(key);
      }
      setNotePreviews((prev) => (prev[key] === content ? prev : { ...prev, [key]: content }));
    },
    [dataVersion]
  );

  // Lazily load uncached/stale Markdown notes when SearchPalette opens so note search works globally.
  useEffect(() => {
    if (!searchOpen || !bootstrap) return;

    if (attemptedNoteFetchRef.current.version !== dataVersion) {
      attemptedNoteFetchRef.current = { version: dataVersion, keys: new Set() };
    }

    const noteFilesToFetch: string[] = [];
    for (const list of Object.values(bootstrap.entities)) {
      for (const entity of list) {
        if (!entity.noteFile) continue;
        const key = normalizeNoteKey(entity.noteFile);
        if (!key || attemptedNoteFetchRef.current.keys.has(key)) continue;
        attemptedNoteFetchRef.current.keys.add(key);
        noteFilesToFetch.push(entity.noteFile);
      }
    }

    if (noteFilesToFetch.length === 0) return;

    let cancelled = false;
    void Promise.allSettled(
      noteFilesToFetch.map(async (noteFile) => {
        const res = await fetchNote(noteFile);
        return { key: normalizeNoteKey(noteFile), content: res.content };
      })
    ).then((results) => {
      if (cancelled) return;
      setNotePreviews((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const result of results) {
          if (result.status === "fulfilled" && result.value.key) {
            if (next[result.value.key] !== result.value.content) {
              next[result.value.key] = result.value.content;
              changed = true;
            }
          }
        }
        return changed ? next : prev;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [bootstrap, dataVersion, searchOpen]);

  const handlePreviewAnchor = useCallback(
    (anchor: LayerAnchor) => {
      if (!activeFloor) return;
      setAnchorDraft({ layerId: activeFloor.id, anchor });
    },
    [activeFloor]
  );

  const handleSaveAnchor = useCallback(
    async (layerId: string, anchor: LayerAnchor) => {
      const updated = await saveLayerAnchor(layerId, anchor);
      setAnchorDraft((prev) => (prev?.layerId === layerId ? null : prev));
      return updated;
    },
    [saveLayerAnchor]
  );

  const handleResetAnchor = useCallback(() => {
    setAnchorDraft(null);
  }, []);

  const selectedEntity = useMemo(() => {
    if (!bootstrap || !selectedEntityId) return null;
    for (const list of Object.values(bootstrap.entities)) {
      const found = list.find((e) => e.id === selectedEntityId);
      if (found) return found;
    }
    return null;
  }, [bootstrap, selectedEntityId]);

  const defaultCreatePosition = useMemo<EntityPosition>(
    () => ({ x: viewport.centerX, y: viewport.centerY }),
    [viewport.centerX, viewport.centerY]
  );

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
  const calibratorAnchor =
    activeFloor?.kind === "child" && activeFloor.anchor
      ? (activeFloorAnchorOverride ?? activeFloor.anchor)
      : null;

  return (
    <main className="atlas-shell">
      <header className="atlas-topbar">
        <div className="atlas-title-pill">
          <strong>{bootstrap.manifest.title}</strong>
          {bootstrap.manifest.subtitle && <span>{bootstrap.manifest.subtitle}</span>}
        </div>

        <div className="atlas-toolbar" role="toolbar" aria-label="Map controls">
          <button
            type="button"
            className="atlas-btn"
            onClick={() => setSearchOpen(true)}
            aria-label="Search (Ctrl+K)"
          >
            <span>Search</span>
            <kbd className="atlas-kbd">Ctrl+K</kbd>
          </button>

          <span className="atlas-toolbar-sep" role="separator" aria-orientation="vertical" />

          {variants.length > 0 && (
            <>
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
              <span className="atlas-toolbar-sep" role="separator" aria-orientation="vertical" />
            </>
          )}

          <div className="atlas-toolbar-group" role="group" aria-label="Zoom presets">
            <button type="button" className="atlas-btn" onClick={handleZoomStreet}>
              Street
            </button>
            <button type="button" className="atlas-btn" onClick={handleZoomHome}>
              My House
            </button>
          </div>

          <span className="atlas-toolbar-sep" role="separator" aria-orientation="vertical" />

          <button
            type="button"
            className="atlas-btn"
            onClick={() => setDataDialogOpen(true)}
            aria-label="Data Pack"
          >
            Data
          </button>

          {bootstrap.capabilities.writable && (
            <>
              <span className="atlas-toolbar-sep" role="separator" aria-orientation="vertical" />
              <div className="atlas-toolbar-group" role="group" aria-label="Editing">
                <button
                  type="button"
                  className="atlas-btn"
                  aria-pressed={editMode}
                  onClick={() => setEditMode((prev) => !prev)}
                >
                  Edit Mode
                </button>
                <button
                  type="button"
                  className="atlas-btn atlas-btn-accent-outline"
                  onClick={() => {
                    if (!confirmDiscardIfDirty()) return;
                    setSelectedEntityId(null);
                    setIsCreatingEntity(true);
                  }}
                >
                  + Add
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <div className="atlas-workspace">
        <div className="atlas-canvas-pane">
          <SpatialCanvas
            ref={canvasRef}
            bootstrap={bootstrap}
            activeVariantId={activeVariantId}
            activeFloorId={activeFloorId}
            onActiveFloorChange={setActiveFloorId}
            selectedEntityId={selectedEntityId}
            onSelectEntity={handleSelectEntity}
            editMode={editMode}
            onMoveEntityPin={handleMoveEntityPin}
            viewport={viewport}
            onViewportChange={handleViewportChange}
            peelState={peelState}
            floorOverride={floorOverride}
            onFloorOverrideChange={setFloorOverride}
            anchorOverride={activeFloorAnchorOverride}
            dataVersion={dataVersion}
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
        </div>

        <ContextPanel
          bootstrap={bootstrap}
          peelState={peelState}
          floorOverride={floorOverride}
          activeFloor={activeFloor}
          selectedEntity={selectedEntity}
          isCreatingEntity={isCreatingEntity}
          defaultCreatePosition={defaultCreatePosition}
          editMode={editMode}
          haConnected={effectiveHaConnected}
          haStates={haStates}
          externalUpdatePending={externalUpdatePending}
          reloadToken={reloadToken}
          dataVersion={dataVersion}
          onReloadUpdates={handleReloadUpdates}
          onDismissExternalUpdate={dismissExternalUpdate}
          onSelectEntity={handleSelectEntity}
          onSelectAndPanEntity={handleSelectAndPanEntity}
          onCancelCreate={() => {
            if (!confirmDiscardIfDirty()) return;
            setIsCreatingEntity(false);
          }}
          onSaveEntity={saveEntity}
          onDeleteEntity={removeEntity}
          onDirtyChange={setIsFormDirty}
          onEntityCreated={(created) => {
            setIsCreatingEntity(false);
            setSelectedEntityId(created.id);
          }}
          onEntityDeleted={() => {
            setSelectedEntityId(null);
          }}
          onNoteLoaded={handleNoteLoaded}
          calibratorLayer={activeFloor}
          calibratorAnchor={calibratorAnchor}
          calibratorHasChanges={Boolean(
            activeFloorAnchorOverride &&
              activeFloor?.anchor &&
              (activeFloorAnchorOverride.x !== activeFloor.anchor.x ||
                activeFloorAnchorOverride.y !== activeFloor.anchor.y ||
                activeFloorAnchorOverride.width !== activeFloor.anchor.width ||
                activeFloorAnchorOverride.height !== activeFloor.anchor.height ||
                activeFloorAnchorOverride.rotationDeg !== activeFloor.anchor.rotationDeg)
          )}
          onPreviewAnchor={handlePreviewAnchor}
          onSaveAnchor={handleSaveAnchor}
          onResetAnchor={handleResetAnchor}
        />
      </div>

      <SearchPalette
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
        bootstrap={bootstrap}
        notePreviews={notePreviews}
        onSelectResult={handleSelectAndPanEntity}
      />

      <DataPackDialog
        isOpen={dataDialogOpen}
        onClose={() => setDataDialogOpen(false)}
        writable={bootstrap.capabilities.writable}
        onDataUpdated={async () => {
          await handleReloadUpdates();
        }}
      />
    </main>
  );
}

export default App;
