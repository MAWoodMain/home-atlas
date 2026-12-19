import { useId, useState } from "react";
import type { LayerAnchor, LayerDefinition } from "@home-atlas/shared";

export interface LayerCalibratorProps {
  layer: LayerDefinition;
  anchor: LayerAnchor;
  hasUnsavedChanges: boolean;
  onPreviewAnchor: (anchor: LayerAnchor) => void;
  onSaveAnchor: (layerId: string, anchor: LayerAnchor) => Promise<LayerDefinition>;
  onResetAnchor: () => void;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function LayerCalibrator({
  layer,
  anchor,
  hasUnsavedChanges,
  onPreviewAnchor,
  onSaveAnchor,
  onResetAnchor
}: LayerCalibratorProps) {
  const headingId = useId();
  const xId = useId();
  const yId = useId();
  const widthId = useId();
  const heightId = useId();
  const rotId = useId();

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  const updateField = (key: keyof LayerAnchor, raw: string) => {
    if (raw.trim() === "") return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;

    let nextValue = parsed;
    if (key === "x" || key === "y") {
      nextValue = clamp(parsed, 0, 1);
    } else if (key === "width" || key === "height") {
      nextValue = clamp(parsed, 0.01, 1);
    } else if (key === "rotationDeg") {
      nextValue = clamp(parsed, -360, 360);
    }

    setSavedToast(false);
    setError(null);
    onPreviewAnchor({
      ...anchor,
      [key]: nextValue
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSavedToast(false);
    try {
      await onSaveAnchor(layer.id, anchor);
      setSavedToast(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="calibrator-card" aria-labelledby={headingId}>
      <div className="calibrator-header">
        <div>
          <h3 id={headingId} className="calibrator-title">
            Floor Alignment
          </h3>
          <p className="calibrator-subtitle">{layer.label}</p>
        </div>
        {hasUnsavedChanges && <span className="atlas-pill-warn">Unsaved</span>}
      </div>

      <div className="calibrator-grid">
        <div className="calibrator-row">
          <label htmlFor={xId}>X Position</label>
          <input
            type="range"
            aria-label="X Position slider"
            min={0}
            max={1}
            step={0.001}
            value={anchor.x}
            onChange={(e) => updateField("x", e.target.value)}
          />
          <input
            id={xId}
            type="number"
            min={0}
            max={1}
            step={0.001}
            value={Number(anchor.x.toFixed(4))}
            onChange={(e) => updateField("x", e.target.value)}
          />
        </div>

        <div className="calibrator-row">
          <label htmlFor={yId}>Y Position</label>
          <input
            type="range"
            aria-label="Y Position slider"
            min={0}
            max={1}
            step={0.001}
            value={anchor.y}
            onChange={(e) => updateField("y", e.target.value)}
          />
          <input
            id={yId}
            type="number"
            min={0}
            max={1}
            step={0.001}
            value={Number(anchor.y.toFixed(4))}
            onChange={(e) => updateField("y", e.target.value)}
          />
        </div>

        <div className="calibrator-row">
          <label htmlFor={widthId}>Width</label>
          <input
            type="range"
            aria-label="Width slider"
            min={0.02}
            max={1}
            step={0.002}
            value={anchor.width}
            onChange={(e) => updateField("width", e.target.value)}
          />
          <input
            id={widthId}
            type="number"
            min={0.01}
            max={1}
            step={0.002}
            value={Number(anchor.width.toFixed(4))}
            onChange={(e) => updateField("width", e.target.value)}
          />
        </div>

        <div className="calibrator-row">
          <label htmlFor={heightId}>Height</label>
          <input
            type="range"
            aria-label="Height slider"
            min={0.02}
            max={1}
            step={0.002}
            value={anchor.height}
            onChange={(e) => updateField("height", e.target.value)}
          />
          <input
            id={heightId}
            type="number"
            min={0.01}
            max={1}
            step={0.002}
            value={Number(anchor.height.toFixed(4))}
            onChange={(e) => updateField("height", e.target.value)}
          />
        </div>

        <div className="calibrator-row">
          <label htmlFor={rotId}>Rotation (°)</label>
          <input
            type="range"
            aria-label="Rotation slider"
            min={-180}
            max={180}
            step={0.5}
            value={anchor.rotationDeg}
            onChange={(e) => updateField("rotationDeg", e.target.value)}
          />
          <input
            id={rotId}
            type="number"
            min={-360}
            max={360}
            step={0.5}
            value={Number(anchor.rotationDeg.toFixed(2))}
            onChange={(e) => updateField("rotationDeg", e.target.value)}
          />
        </div>
      </div>

      {error && (
        <p className="atlas-inline-error" role="alert">
          {error}
        </p>
      )}
      {savedToast && !hasUnsavedChanges && (
        <p className="atlas-inline-success" role="status">
          Alignment saved.
        </p>
      )}

      <div className="calibrator-actions">
        <button
          type="button"
          className="atlas-btn atlas-btn-primary"
          disabled={saving}
          onClick={() => void handleSave()}
        >
          {saving ? "Saving…" : "Save Alignment"}
        </button>
        <button
          type="button"
          className="atlas-btn atlas-btn-subtle"
          disabled={saving || !hasUnsavedChanges}
          onClick={() => {
            setSavedToast(false);
            setError(null);
            onResetAnchor();
          }}
        >
          Reset
        </button>
      </div>
    </section>
  );
}
