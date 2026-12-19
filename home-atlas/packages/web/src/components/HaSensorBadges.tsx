import type { HaEntityBinding, HaStateSnapshot } from "@home-atlas/shared";

export interface HaSensorBadgesProps {
  haEntities?: HaEntityBinding[];
  haConnected: boolean;
  states: Record<string, HaStateSnapshot>;
  loading?: boolean;
  compact?: boolean;
}

export function HaSensorBadges({
  haEntities,
  haConnected,
  states,
  loading = false,
  compact = false
}: HaSensorBadgesProps) {
  if (!haEntities || haEntities.length === 0) {
    return null;
  }

  return (
    <div
      className={compact ? "ha-badges ha-badges-compact" : "ha-badges"}
      aria-label="Home Assistant sensors"
    >
      {haEntities.map((binding) => {
        if (!haConnected) {
          return (
            <span
              key={binding.entityId}
              className="ha-badge ha-badge-offline"
              title={`${binding.label} (${binding.entityId}) — Home Assistant offline`}
            >
              <span className="ha-badge-dot" aria-hidden="true" />
              <span className="ha-badge-label">{binding.label}</span>
              <span className="ha-badge-value">HA offline</span>
            </span>
          );
        }

        const snapshot = states[binding.entityId];
        const unit = binding.unitOverride ?? snapshot?.unitOfMeasurement ?? "";
        const rawState = snapshot?.state;
        const isUnavailable = rawState === "unavailable" || rawState === "unknown";
        const formattedValue = snapshot
          ? unit && !isUnavailable
            ? `${snapshot.state} ${unit}`
            : snapshot.state
          : loading
            ? "…"
            : "—";
        const friendlyName = snapshot?.friendlyName;
        const showFriendly =
          !compact && Boolean(friendlyName) && friendlyName !== binding.label;

        return (
          <span
            key={binding.entityId}
            className={`ha-badge${isUnavailable ? " ha-badge-muted" : " ha-badge-live"}`}
            title={
              friendlyName
                ? `${friendlyName} (${binding.entityId})`
                : `${binding.label} (${binding.entityId})`
            }
          >
            <span className="ha-badge-dot" aria-hidden="true" />
            <span className="ha-badge-label">
              {binding.label}
              {showFriendly ? (
                <span className="ha-badge-friendly"> ({friendlyName})</span>
              ) : null}
            </span>
            <span className="ha-badge-value">{formattedValue}</span>
          </span>
        );
      })}
    </div>
  );
}
