import { useMemo, useState } from "react";
import type {
  BootstrapPayload,
  Entity,
  EntityPosition,
  HaStateSnapshot,
  LayerAnchor,
  LayerDefinition,
  RoofPeelResult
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

type StreetTab = "all" | "houses" | "schedules" | "utilities" | "local";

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
  const [collapsed, setCollapsed] = useState(false);
  const [streetTab, setStreetTab] = useState<StreetTab>("all");

  const isInteriorView =
    Boolean(activeFloor) &&
    peelState.isInteriorContext &&
    floorOverride !== "roof";

  const houses = bootstrap.entities.houses ?? [];
  const schedules = bootstrap.entities.schedules ?? [];
  const utilities = bootstrap.entities.utilities ?? [];
  const localInfo = bootstrap.entities.local ?? [];
  const allEntities = useMemo(
    () => Object.values(bootstrap.entities).flat(),
    [bootstrap.entities]
  );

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
                            {room.fields.dimensions && (
                              <span className="atlas-chip atlas-chip-muted">
                                {String(room.fields.dimensions)}
                              </span>
                            )}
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
                            {util.fields.provider && (
                              <span className="atlas-chip atlas-chip-muted">
                                {String(util.fields.provider)}
                              </span>
                            )}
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
                            <span className="atlas-chip atlas-chip-muted">
                              {item.category}
                            </span>
                          </div>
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
                {(
                  [
                    ["all", "All"],
                    ["houses", "Houses"],
                    ["schedules", "Bins"],
                    ["utilities", "Utilities"],
                    ["local", "Local"]
                  ] as const
                ).map(([tabKey, tabLabel]) => (
                  <button
                    key={tabKey}
                    type="button"
                    role="tab"
                    aria-selected={streetTab === tabKey}
                    className="overview-tab"
                    onClick={() => setStreetTab(tabKey)}
                  >
                    {tabLabel}
                  </button>
                ))}
              </div>

              {(streetTab === "all" || streetTab === "houses") && houses.length > 0 && (
                <section className="overview-section" aria-label="Houses and neighbours">
                  <h3 className="overview-section-title">Houses &amp; Neighbours</h3>
                  <ul className="overview-card-list">
                    {houses.map((house) => (
                      <li key={house.id}>
                        <button
                          type="button"
                          className="overview-card"
                          data-home={house.isHome ? "true" : "false"}
                          onClick={() => onSelectAndPanEntity(house)}
                        >
                          <div className="overview-card-head">
                            <span className="overview-card-title">{house.title}</span>
                            {house.isHome && (
                              <span className="atlas-chip atlas-chip-home">Home</span>
                            )}
                          </div>
                          {house.fields.residents && (
                            <p className="overview-card-meta">
                              {String(house.fields.residents)}
                            </p>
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
                    ))}
                  </ul>
                </section>
              )}

              {(streetTab === "all" || streetTab === "schedules") && schedules.length > 0 && (
                <section className="overview-section" aria-label="Bin schedules">
                  <h3 className="overview-section-title">Bins &amp; Schedules</h3>
                  <ul className="overview-card-list">
                    {schedules.map((sched) => (
                      <li key={sched.id}>
                        <button
                          type="button"
                          className="overview-card"
                          onClick={() => onSelectAndPanEntity(sched)}
                        >
                          <div className="overview-card-head">
                            <span className="overview-card-title">{sched.title}</span>
                            {sched.fields.collectionDay && (
                              <span className="atlas-chip atlas-chip-muted">
                                {String(sched.fields.collectionDay)}
                              </span>
                            )}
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
              )}

              {(streetTab === "all" || streetTab === "utilities") && utilities.length > 0 && (
                <section className="overview-section" aria-label="Utilities snapshot">
                  <h3 className="overview-section-title">Utilities Snapshot</h3>
                  <ul className="overview-card-list">
                    {utilities.map((util) => (
                      <li key={util.id}>
                        <button
                          type="button"
                          className="overview-card"
                          onClick={() => onSelectAndPanEntity(util)}
                        >
                          <div className="overview-card-head">
                            <span className="overview-card-title">{util.title}</span>
                            {util.fields.provider && (
                              <span className="atlas-chip atlas-chip-muted">
                                {String(util.fields.provider)}
                              </span>
                            )}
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

              {(streetTab === "all" || streetTab === "local") && localInfo.length > 0 && (
                <section className="overview-section" aria-label="Local info">
                  <h3 className="overview-section-title">Local Info</h3>
                  <ul className="overview-card-list">
                    {localInfo.map((loc) => (
                      <li key={loc.id}>
                        <button
                          type="button"
                          className="overview-card"
                          onClick={() => onSelectAndPanEntity(loc)}
                        >
                          <div className="overview-card-head">
                            <span className="overview-card-title">{loc.title}</span>
                            {loc.fields.phone && (
                              <span className="atlas-chip atlas-chip-muted">
                                {String(loc.fields.phone)}
                              </span>
                            )}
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
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
