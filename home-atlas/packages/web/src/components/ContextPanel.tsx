import { useEffect, useMemo, useRef, useState } from "react";
import {
  summarizeOccupants,
  type BootstrapPayload,
  type CollectionDefinition,
  type Entity,
  type EntityPosition,
  type HaStateSnapshot,
  type LayerAnchor,
  type LayerDefinition,
  type RoofPeelResult
} from "@home-atlas/shared";
import type { FloorOverride } from "./FloorSwitcher.js";
import { EntityDetailEditor } from "./EntityDetailEditor.js";
import { HaSensorBadges } from "./HaSensorBadges.js";
import { LayerCalibrator } from "./LayerCalibrator.js";

export interface ContextPanelProps {
  bootstrap: BootstrapPayload;
  peelState: RoofPeelResult;
  floorOverride: FloorOverride;
  activeFloor: LayerDefinition | null;
  selectedEntity: Entity | null;
  isCreatingEntity: boolean;
  defaultCreatePosition?: EntityPosition;
  editMode: boolean;
  haConnected: boolean;
  haStates: Record<string, HaStateSnapshot>;
  externalUpdatePending: boolean;
  reloadToken: number;
  dataVersion: number;
  onReloadUpdates: () => Promise<void>;
  onDismissExternalUpdate: () => void;
  onSelectEntity: (entity: Entity | null) => void;
  onSelectAndPanEntity: (entity: Entity) => void;
  onCancelCreate: () => void;
  onSaveEntity: (
    collection: string,
    entity: Entity,
    options?: { create?: boolean }
  ) => Promise<Entity>;
  onDeleteEntity: (collection: string, id: string) => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
  onEntityCreated: (entity: Entity) => void;
  onEntityDeleted: (id: string) => void;
  onNoteLoaded?: (noteFile: string, content: string) => void;
  calibratorLayer: LayerDefinition | null;
  calibratorAnchor: LayerAnchor | null;
  calibratorHasChanges: boolean;
  onPreviewAnchor: (anchor: LayerAnchor) => void;
  onSaveAnchor: (layerId: string, anchor: LayerAnchor) => Promise<LayerDefinition>;
  onResetAnchor: () => void;
}

const STREET_TAB_LABELS: Record<string, string> = {
  houses: "Houses",
  schedules: "Bins",
  utilities: "Utilities",
  local: "Local"
};

function isNarrowViewport(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(max-width: 899px)").matches
  );
}

function getFirstSummaryField(entity: Entity, col?: CollectionDefinition): string | null {
  for (const schema of col?.fieldSchema ?? []) {
    const val = entity.fields[schema.key];
    if (val !== undefined && val !== "") {
      return `${schema.label}: ${typeof val === "boolean" ? (val ? "Yes" : "No") : String(val)}`;
    }
  }
  for (const [key, val] of Object.entries(entity.fields)) {
    if (val !== undefined && val !== "") {
      return `${key}: ${typeof val === "boolean" ? (val ? "Yes" : "No") : String(val)}`;
    }
  }
  return null;
}

export function ContextPanel({
  bootstrap,
  peelState,
  floorOverride,
  activeFloor,
  selectedEntity,
  isCreatingEntity,
  defaultCreatePosition,
  editMode,
  haConnected,
  haStates,
  externalUpdatePending,
  reloadToken,
  dataVersion,
  onReloadUpdates,
  onDismissExternalUpdate,
  onSelectEntity,
  onSelectAndPanEntity,
  onCancelCreate,
  onSaveEntity,
  onDeleteEntity,
  onDirtyChange,
  onEntityCreated,
  onEntityDeleted,
  onNoteLoaded,
  calibratorLayer,
  calibratorAnchor,
  calibratorHasChanges,
  onPreviewAnchor,
  onSaveAnchor,
  onResetAnchor
}: ContextPanelProps) {
  const [collapsed, setCollapsed] = useState<boolean>(isNarrowViewport);
  const [streetTab, setStreetTab] = useState<string>("all");

  const selectionKey = isCreatingEntity ? "__create__" : (selectedEntity?.id ?? null);
  const prevSelectionKeyRef = useRef<string | null>(selectionKey);
  useEffect(() => {
    if (selectionKey && selectionKey !== prevSelectionKeyRef.current) {
      setCollapsed(false);
    }
    prevSelectionKeyRef.current = selectionKey;
  }, [selectionKey]);

  const isInteriorView =
    Boolean(activeFloor) &&
    peelState.isInteriorContext &&
    floorOverride !== "roof";

  const houses = bootstrap.entities.houses ?? [];
  const allEntities = useMemo(
    () => Object.values(bootstrap.entities).flat(),
    [bootstrap.entities]
  );

  const interiorLayerIds = useMemo(
    () => new Set(bootstrap.layers.filter((l) => l.levelGroup === "interior").map((l) => l.id)),
    [bootstrap.layers]
  );

  const streetCollections = useMemo(() => {
    const seen = new Set<string>();
    const result: Array<{ id: string; label: string; tabLabel: string; def?: CollectionDefinition }> = [];

    for (const col of bootstrap.manifest.collections) {
      seen.add(col.id);
      const entities = bootstrap.entities[col.id] ?? [];
      const hasStreetEntities = entities.some((e) => !interiorLayerIds.has(e.layerId));
      if (col.layerScope !== "interior" || hasStreetEntities) {
        result.push({
          id: col.id,
          label: col.label,
          tabLabel: STREET_TAB_LABELS[col.id] ?? col.label,
          def: col
        });
      }
    }

    for (const [colId, entities] of Object.entries(bootstrap.entities)) {
      if (seen.has(colId) || entities.length === 0) continue;
      if (entities.some((e) => !interiorLayerIds.has(e.layerId))) {
        result.push({
          id: colId,
          label: colId,
          tabLabel: STREET_TAB_LABELS[colId] ?? colId
        });
      }
    }

    return result;
  }, [bootstrap.entities, bootstrap.manifest.collections, interiorLayerIds]);

  const collectionLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const col of bootstrap.manifest.collections) {
      map.set(col.id, col.label);
    }
    return map;
  }, [bootstrap.manifest.collections]);

  const floorEntities = useMemo(() => {
    if (!activeFloor) return [];
    return allEntities.filter((entity) => entity.layerId === activeFloor.id);
  }, [activeFloor, allEntities]);

  const floorRooms = useMemo(
    () => floorEntities.filter((e) => e.collection === "rooms"),
    [floorEntities]
  );
  const floorUtilities = useMemo(
    () => floorEntities.filter((e) => e.collection === "utilities"),
    [floorEntities]
  );
  const floorOther = useMemo(
    () =>
      floorEntities.filter(
        (e) => e.collection !== "rooms" && e.collection !== "utilities"
      ),
    [floorEntities]
  );

  const parentFloorEntity = useMemo(() => {
    if (!activeFloor?.parentEntityId) return null;
    return allEntities.find((e) => e.id === activeFloor.parentEntityId) ?? null;
  }, [activeFloor?.parentEntityId, allEntities]);

  const floorLinkedNotes = useMemo(() => {
    const noted: Array<{ entity: Entity; hint: string }> = [];
    if (parentFloorEntity?.noteFile) {
      noted.push({ entity: parentFloorEntity, hint: "Parent building note" });
    }
    for (const item of floorEntities) {
      if (item.noteFile && item.id !== parentFloorEntity?.id) {
        noted.push({
          entity: item,
          hint: collectionLabelMap.get(item.collection) ?? item.collection
        });
      }
    }
    return noted;
  }, [collectionLabelMap, floorEntities, parentFloorEntity]);

  const panelContextTitle = isCreatingEntity
    ? "New Item"
    : selectedEntity
      ? selectedEntity.title
      : isInteriorView && activeFloor
        ? activeFloor.label
        : "Street & Neighbours";

  return (
    <aside
      className="context-panel"
      aria-label="Context Inspector"
      data-collapsed={collapsed ? "true" : "false"}
      data-context={isInteriorView ? "interior" : "street"}
    >
      <div className="context-panel-grabber">
        <button
          type="button"
          className="context-panel-toggle"
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand inspector panel" : "Collapse inspector panel"}
          onClick={() => setCollapsed((prev) => !prev)}
        >
          <span className="context-panel-handle" aria-hidden="true" />
          <span className="context-panel-bar-title">
            {collapsed ? panelContextTitle : "Inspector"}
          </span>
          <span className="context-panel-chevron" aria-hidden="true">
            {collapsed ? "▲" : "▼"}
          </span>
        </button>
      </div>

      {!collapsed && (
        <div className="context-panel-scroll">
          {externalUpdatePending && (
            <div className="external-update-banner" role="status">
              <span className="external-update-text">
                Updated on disk — external edit detected.
              </span>
              <div className="external-update-actions">
                <button
                  type="button"
                  className="atlas-btn atlas-btn-primary"
                  onClick={() => void onReloadUpdates()}
                >
                  Reload
                </button>
                <button
                  type="button"
                  className="atlas-btn atlas-btn-subtle"
                  onClick={onDismissExternalUpdate}
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {selectedEntity || isCreatingEntity ? (
            <EntityDetailEditor
              key={isCreatingEntity ? "__create__" : (selectedEntity?.id ?? "none")}
              entity={selectedEntity}
              isCreating={isCreatingEntity}
              defaultPosition={defaultCreatePosition}
              bootstrap={bootstrap}
              activeFloorId={activeFloor?.id ?? null}
              isInteriorContext={isInteriorView}
              haConnected={haConnected}
              haStates={haStates}
              reloadToken={reloadToken}
              dataVersion={dataVersion}
              onBack={() => {
                if (isCreatingEntity) {
                  onCancelCreate();
                } else {
                  onSelectEntity(null);
                }
              }}
              onSaveEntity={onSaveEntity}
              onDeleteEntity={onDeleteEntity}
              onDirtyChange={onDirtyChange}
              onEntityCreated={onEntityCreated}
              onEntityDeleted={onEntityDeleted}
              onNoteLoaded={onNoteLoaded}
            />
          ) : isInteriorView && activeFloor ? (
            <div className="overview-container">
              <header className="overview-header">
                <div>
                  <span className="atlas-eyebrow">Active Floor Overview</span>
                  <h2 className="overview-title">{activeFloor.label}</h2>
                </div>
                <span className="atlas-chip">{floorEntities.length} items</span>
              </header>

              {editMode && calibratorLayer && calibratorAnchor && (
                <LayerCalibrator
                  layer={calibratorLayer}
                  anchor={calibratorAnchor}
                  hasUnsavedChanges={calibratorHasChanges}
                  onPreviewAnchor={onPreviewAnchor}
                  onSaveAnchor={onSaveAnchor}
                  onResetAnchor={onResetAnchor}
                />
              )}

              <section className="overview-section" aria-label="Rooms and fixtures">
                <h3 className="overview-section-title">Rooms &amp; Fixtures</h3>
                {floorRooms.length === 0 ? (
                  <p className="atlas-muted-text">No rooms mapped on this floor yet.</p>
                ) : (
                  <ul className="overview-card-list">
                    {floorRooms.map((room) => (
                      <li key={room.id}>
                        <button
                          type="button"
                          className="overview-card"
                          onClick={() => onSelectAndPanEntity(room)}
                        >
                          <div className="overview-card-head">
                            <span className="overview-card-title">{room.title}</span>
                            <div className="entity-badges">
                              {room.noteFile && (
                                <span className="atlas-chip atlas-chip-muted">Note</span>
                              )}
                              {room.fields.dimensions && (
                                <span className="atlas-chip atlas-chip-muted">
                                  {String(room.fields.dimensions)}
                                </span>
                              )}
                            </div>
                          </div>
                          {room.fields.keyFixtures && (
                            <p className="overview-card-meta">
                              {String(room.fields.keyFixtures)}
                            </p>
                          )}
                          <HaSensorBadges
                            haEntities={room.haEntities}
                            haConnected={haConnected}
                            states={haStates}
                            compact
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {floorUtilities.length > 0 && (
                <section className="overview-section" aria-label="Floor utilities">
                  <h3 className="overview-section-title">Floor Utilities &amp; Meters</h3>
                  <ul className="overview-card-list">
                    {floorUtilities.map((util) => (
                      <li key={util.id}>
                        <button
                          type="button"
                          className="overview-card"
                          onClick={() => onSelectAndPanEntity(util)}
                        >
                          <div className="overview-card-head">
                            <span className="overview-card-title">{util.title}</span>
                            <div className="entity-badges">
                              {util.noteFile && (
                                <span className="atlas-chip atlas-chip-muted">Note</span>
                              )}
                              {util.fields.provider && (
                                <span className="atlas-chip atlas-chip-muted">
                                  {String(util.fields.provider)}
                                </span>
                              )}
                            </div>
                          </div>
                          {util.fields.location && (
                            <p className="overview-card-meta">
                              {String(util.fields.location)}
                            </p>
                          )}
                          <HaSensorBadges
                            haEntities={util.haEntities}
                            haConnected={haConnected}
                            states={haStates}
                            compact
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {floorOther.length > 0 && (
                <section className="overview-section" aria-label="Other floor items">
                  <h3 className="overview-section-title">Other Items</h3>
                  <ul className="overview-card-list">
                    {floorOther.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="overview-card"
                          onClick={() => onSelectAndPanEntity(item)}
                        >
                          <div className="overview-card-head">
                            <span className="overview-card-title">{item.title}</span>
                            <div className="entity-badges">
                              {item.noteFile && (
                                <span className="atlas-chip atlas-chip-muted">Note</span>
                              )}
                              <span className="atlas-chip atlas-chip-muted">
                                {collectionLabelMap.get(item.collection) ?? item.category}
                              </span>
                            </div>
                          </div>
                          <HaSensorBadges
                            haEntities={item.haEntities}
                            haConnected={haConnected}
                            states={haStates}
                            compact
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {floorLinkedNotes.length > 0 && (
                <section className="overview-section" aria-label="Floor and linked notes">
                  <h3 className="overview-section-title">Linked Notes</h3>
                  <ul className="overview-card-list">
                    {floorLinkedNotes.map(({ entity: notedEntity, hint }) => (
                      <li key={`note-${notedEntity.id}`}>
                        <button
                          type="button"
                          className="overview-card"
                          onClick={() => onSelectAndPanEntity(notedEntity)}
                        >
                          <div className="overview-card-head">
                            <span className="overview-card-title">{notedEntity.title}</span>
                            <span className="atlas-chip atlas-chip-muted">Note</span>
                          </div>
                          <p className="overview-card-sub">{hint}</p>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          ) : (
            <div className="overview-container">
              <header className="overview-header">
                <div>
                  <span className="atlas-eyebrow">Street Overview</span>
                  <h2 className="overview-title">Street &amp; Neighbours</h2>
                </div>
                <span className="atlas-chip">{houses.length} houses</span>
              </header>

              <div className="overview-tabs" role="tablist" aria-label="Overview sections">
                <button
                  type="button"
                  role="tab"
                  aria-selected={streetTab === "all"}
                  className="overview-tab"
                  onClick={() => setStreetTab("all")}
                >
                  All
                </button>
                {streetCollections.map((col) => (
                  <button
                    key={col.id}
                    type="button"
                    role="tab"
                    aria-selected={streetTab === col.id}
                    className="overview-tab"
                    onClick={() => setStreetTab(col.id)}
                  >
                    {col.tabLabel}
                  </button>
                ))}
              </div>

              {streetCollections.map((col) => {
                if (streetTab !== "all" && streetTab !== col.id) return null;
                const items = bootstrap.entities[col.id] ?? [];
                if (items.length === 0) return null;

                if (col.id === "houses") {
                  return (
                    <section key={col.id} className="overview-section" aria-label="Houses and neighbours">
                      <h3 className="overview-section-title">Houses &amp; Neighbours</h3>
                      <ul className="overview-card-list">
                        {items.map((house) => {
                          const occSummary = summarizeOccupants(house.occupants);
                          return (
                            <li key={house.id}>
                              <button
                                type="button"
                                className="overview-card"
                                data-home={house.isHome ? "true" : "false"}
                                onClick={() => onSelectAndPanEntity(house)}
                              >
                                <div className="overview-card-head">
                                  <span className="overview-card-title">{house.title}</span>
                                  <div className="entity-badges">
                                    {house.noteFile && (
                                      <span className="atlas-chip atlas-chip-muted">Note</span>
                                    )}
                                    {house.isHome && (
                                      <span className="atlas-chip atlas-chip-home">Home</span>
                                    )}
                                  </div>
                                </div>
                                {occSummary.countBadges.length > 0 && (
                                  <div className="occupants-summary-chips">
                                    {occSummary.countBadges.map((badge) => (
                                      <span
                                        key={badge.kind}
                                        className="occupant-summary-chip"
                                        data-kind={badge.kind}
                                        data-uncertain={badge.hasUncertainty ? "true" : "false"}
                                      >
                                        {badge.label}
                                        {badge.hasUncertainty ? " ?" : ""}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                {occSummary.namesPreview ? (
                                  <p className="overview-card-meta">{occSummary.namesPreview}</p>
                                ) : (
                                  house.fields.residents && (
                                    <p className="overview-card-meta">
                                      {String(house.fields.residents)}
                                    </p>
                                  )
                                )}
                                {house.fields.binArrangement && (
                                  <p className="overview-card-sub">
                                    {String(house.fields.binArrangement)}
                                  </p>
                                )}
                                <HaSensorBadges
                                  haEntities={house.haEntities}
                                  haConnected={haConnected}
                                  states={haStates}
                                  compact
                                />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                }

                if (col.id === "schedules") {
                  return (
                    <section key={col.id} className="overview-section" aria-label="Bin schedules">
                      <h3 className="overview-section-title">Bins &amp; Schedules</h3>
                      <ul className="overview-card-list">
                        {items.map((sched) => (
                          <li key={sched.id}>
                            <button
                              type="button"
                              className="overview-card"
                              onClick={() => onSelectAndPanEntity(sched)}
                            >
                              <div className="overview-card-head">
                                <span className="overview-card-title">{sched.title}</span>
                                <div className="entity-badges">
                                  {sched.noteFile && (
                                    <span className="atlas-chip atlas-chip-muted">Note</span>
                                  )}
                                  {sched.fields.collectionDay && (
                                    <span className="atlas-chip atlas-chip-muted">
                                      {String(sched.fields.collectionDay)}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {sched.fields.cadence && (
                                <p className="overview-card-meta">
                                  {String(sched.fields.cadence)}
                                  {sched.fields.colour ? ` · ${String(sched.fields.colour)}` : ""}
                                </p>
                              )}
                              <HaSensorBadges
                                haEntities={sched.haEntities}
                                haConnected={haConnected}
                                states={haStates}
                                compact
                              />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                }

                if (col.id === "utilities") {
                  return (
                    <section key={col.id} className="overview-section" aria-label="Utilities snapshot">
                      <h3 className="overview-section-title">Utilities Snapshot</h3>
                      <ul className="overview-card-list">
                        {items.map((util) => (
                          <li key={util.id}>
                            <button
                              type="button"
                              className="overview-card"
                              onClick={() => onSelectAndPanEntity(util)}
                            >
                              <div className="overview-card-head">
                                <span className="overview-card-title">{util.title}</span>
                                <div className="entity-badges">
                                  {util.noteFile && (
                                    <span className="atlas-chip atlas-chip-muted">Note</span>
                                  )}
                                  {util.fields.provider && (
                                    <span className="atlas-chip atlas-chip-muted">
                                      {String(util.fields.provider)}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {util.fields.location && (
                                <p className="overview-card-meta">
                                  {String(util.fields.location)}
                                </p>
                              )}
                              <HaSensorBadges
                                haEntities={util.haEntities}
                                haConnected={haConnected}
                                states={haStates}
                                compact
                              />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                }

                if (col.id === "local") {
                  return (
                    <section key={col.id} className="overview-section" aria-label="Local info">
                      <h3 className="overview-section-title">Local Info</h3>
                      <ul className="overview-card-list">
                        {items.map((loc) => (
                          <li key={loc.id}>
                            <button
                              type="button"
                              className="overview-card"
                              onClick={() => onSelectAndPanEntity(loc)}
                            >
                              <div className="overview-card-head">
                                <span className="overview-card-title">{loc.title}</span>
                                <div className="entity-badges">
                                  {loc.noteFile && (
                                    <span className="atlas-chip atlas-chip-muted">Note</span>
                                  )}
                                  {loc.fields.phone && (
                                    <span className="atlas-chip atlas-chip-muted">
                                      {String(loc.fields.phone)}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {loc.fields.address && (
                                <p className="overview-card-meta">{String(loc.fields.address)}</p>
                              )}
                              {loc.fields.hours && (
                                <p className="overview-card-sub">{String(loc.fields.hours)}</p>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                }

                return (
                  <section key={col.id} className="overview-section" aria-label={col.label}>
                    <h3 className="overview-section-title">{col.label}</h3>
                    <ul className="overview-card-list">
                      {items.map((item) => {
                        const summary = getFirstSummaryField(item, col.def);
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              className="overview-card"
                              onClick={() => onSelectAndPanEntity(item)}
                            >
                              <div className="overview-card-head">
                                <span className="overview-card-title">{item.title}</span>
                                <div className="entity-badges">
                                  {item.noteFile && (
                                    <span className="atlas-chip atlas-chip-muted">Note</span>
                                  )}
                                  <span className="atlas-chip atlas-chip-muted">
                                    {item.category}
                                  </span>
                                </div>
                              </div>
                              {summary && <p className="overview-card-meta">{summary}</p>}
                              <HaSensorBadges
                                haEntities={item.haEntities}
                                haConnected={haConnected}
                                states={haStates}
                                compact
                              />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
