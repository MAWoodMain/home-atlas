import type { LayerDefinition } from "@home-atlas/shared";

export type FloorOverride = "auto" | "roof" | string;

export interface FloorSwitcherProps {
  layers: LayerDefinition[];
  activeFloorId: string | null;
  floorOverride: FloorOverride;
  peelProgress: number;
  isHomeFocused: boolean;
  visible?: boolean;
  onSelectRoof: () => void;
  onSelectFloor: (floorId: string) => void;
}

export function FloorSwitcher({
  layers,
  activeFloorId,
  floorOverride,
  peelProgress,
  isHomeFocused,
  visible,
  onSelectRoof,
  onSelectFloor
}: FloorSwitcherProps) {
  const isVisible =
    isHomeFocused && (visible ?? (peelProgress > 0.05 || floorOverride !== "auto"));
  if (!isVisible) {
    return null;
  }

  const interiorFloors = layers
    .filter((layer) => layer.levelGroup === "interior")
    .sort((a, b) => (b.floorOrder ?? 0) - (a.floorOrder ?? 0));

  if (interiorFloors.length === 0) {
    return null;
  }

  const isRoofActive =
    floorOverride === "roof" || (floorOverride === "auto" && peelProgress <= 0.05);

  return (
    <div
      className="floor-switcher"
      role="toolbar"
      aria-orientation="vertical"
      aria-label="Floor levels"
    >
      <button
        type="button"
        className="atlas-btn"
        aria-pressed={isRoofActive}
        onClick={onSelectRoof}
      >
        Roof
      </button>
      {interiorFloors.map((floor) => {
        const isFloorActive = !isRoofActive && activeFloorId === floor.id;
        return (
          <button
            key={floor.id}
            type="button"
            className="atlas-btn"
            aria-label={floor.label}
            title={floor.label}
            aria-pressed={isFloorActive}
            onClick={() => onSelectFloor(floor.id)}
          >
            {floor.shortLabel ?? floor.label}
          </button>
        );
      })}
    </div>
  );
}
