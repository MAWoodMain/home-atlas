import { useId } from "react";
import {
  OCCUPANT_CONFIDENCE_LABELS,
  formatOccupantPrimaryLabel,
  summarizeOccupants,
  type Occupant,
  type OccupantConfidence,
  type OccupantKind
} from "@home-atlas/shared";

const KIND_META: Record<OccupantKind, { label: string; icon: string }> = {
  adult: { label: "Adult", icon: "👤" },
  child: { label: "Child", icon: "🧒" },
  pet: { label: "Pet", icon: "🐾" }
};

const CONFIDENCE_OPTIONS: OccupantConfidence[] = ["confirmed", "likely", "unsure"];
const KIND_OPTIONS: OccupantKind[] = ["adult", "child", "pet"];

export function createBlankOccupant(kind: OccupantKind): Occupant {
  return {
    id: `occ-${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    kind,
    name: "",
    description: "",
    confidence: "likely",
    roleOrSpecies: "",
    approxAge: "",
    count: "",
    contact: "",
    notes: "",
    former: false
  };
}

export function cleanOccupantsForSave(occupants: Occupant[]): Occupant[] {
  return occupants.map((occ) => {
    const cleaned: Occupant = {
      id: occ.id.trim() || `occ-${occ.kind}-${Date.now().toString(36)}`,
      kind: occ.kind,
      confidence: occ.confidence
    };
    const name = occ.name?.trim();
    if (name) cleaned.name = name;
    const description = occ.description?.trim();
    if (description) cleaned.description = description;
    const roleOrSpecies = occ.roleOrSpecies?.trim();
    if (roleOrSpecies) cleaned.roleOrSpecies = roleOrSpecies;
    const approxAge = occ.approxAge?.trim();
    if (approxAge) cleaned.approxAge = approxAge;
    const count = occ.count?.trim();
    if (count && count !== "1") cleaned.count = count;
    const contact = occ.contact?.trim();
    if (contact) cleaned.contact = contact;
    const notes = occ.notes?.trim();
    if (notes) cleaned.notes = notes;
    if (occ.former) cleaned.former = true;
    return cleaned;
  });
}

export function findInvalidOccupantIndex(occupants: Occupant[]): number {
  return occupants.findIndex(
    (occ) => !occ.name?.trim() && !occ.description?.trim() && !occ.roleOrSpecies?.trim()
  );
}

export function areOccupantsEqual(a: Occupant[], b: Occupant[]): boolean {
  const cleanA = cleanOccupantsForSave(a);
  const cleanB = cleanOccupantsForSave(b);
  return JSON.stringify(cleanA) === JSON.stringify(cleanB);
}

function renderContactLink(contact: string) {
  const trimmed = contact.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return <a href={`mailto:${trimmed}`}>{trimmed}</a>;
  }
  if (/^[+\d][\d\s().-]{5,}$/.test(trimmed)) {
    return <a href={`tel:${trimmed}`}>{trimmed}</a>;
  }
  return <span>{trimmed}</span>;
}

function OccupantCardView({ occupant }: { occupant: Occupant }) {
  const kindMeta = KIND_META[occupant.kind];
  const confMeta = OCCUPANT_CONFIDENCE_LABELS[occupant.confidence];
  const hasName = Boolean(occupant.name?.trim());
  const primaryLabel = formatOccupantPrimaryLabel(occupant);
  const countText = occupant.count?.trim();
  const showCount = Boolean(countText && countText !== "1");

  const metaParts: string[] = [];
  if (occupant.roleOrSpecies?.trim()) metaParts.push(occupant.roleOrSpecies.trim());
  if (occupant.approxAge?.trim()) metaParts.push(occupant.approxAge.trim());

  const secondaryDesc = hasName && occupant.description?.trim() ? occupant.description.trim() : "";

  return (
    <article
      className="occupant-card"
      data-kind={occupant.kind}
      data-confidence={occupant.confidence}
      data-former={occupant.former ? "true" : "false"}
    >
      <header className="occupant-card-head">
        <div className="occupant-card-title-group">
          <span className="occupant-kind-chip" data-kind={occupant.kind}>
            <span aria-hidden="true">{kindMeta.icon}</span>
            <span>{kindMeta.label}</span>
          </span>
          {showCount && <span className="occupant-count-chip">×{countText}</span>}
          <h4 className={hasName ? "occupant-name" : "occupant-name occupant-name-unnamed"}>
            {primaryLabel}
          </h4>
        </div>
        <span
          className="occupant-confidence-badge"
          data-confidence={occupant.confidence}
          title={`Certainty: ${confMeta.label}`}
        >
          <span aria-hidden="true">{confMeta.symbol}</span>
          <span>{confMeta.shortLabel}</span>
        </span>
      </header>

      {(metaParts.length > 0 || secondaryDesc || occupant.contact?.trim() || occupant.notes?.trim()) && (
        <div className="occupant-card-body">
          {metaParts.length > 0 && (
            <p className="occupant-meta-line">{metaParts.join(" · ")}</p>
          )}
          {secondaryDesc && <p className="occupant-desc-line">{secondaryDesc}</p>}
          {occupant.contact?.trim() && (
            <p className="occupant-contact-line">
              <span className="occupant-field-k">Contact:</span>{" "}
              {renderContactLink(occupant.contact)}
            </p>
          )}
          {occupant.notes?.trim() && <p className="occupant-notes-line">{occupant.notes.trim()}</p>}
        </div>
      )}
    </article>
  );
}

export interface OccupantsViewProps {
  occupants?: Occupant[];
  canWrite: boolean;
  onQuickAdd: (kind: OccupantKind) => void;
}

export function OccupantsView({ occupants = [], canWrite, onQuickAdd }: OccupantsViewProps) {
  const active = occupants.filter((o) => !o.former);
  const former = occupants.filter((o) => o.former);
  const summary = summarizeOccupants(occupants);

  return (
    <section className="entity-section" aria-label="People, children and pets">
      <div className="occupants-section-head">
        <h3 className="entity-section-heading">People, Children &amp; Pets</h3>
        {summary.countBadges.length > 0 && (
          <div className="occupants-summary-chips">
            {summary.countBadges.map((badge) => (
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
      </div>

      {active.length === 0 ? (
        <p className="atlas-muted-text">
          No people, children, or pets recorded yet.
          {canWrite ? " Add who lives here — even partial or uncertain notes." : ""}
        </p>
      ) : (
        <div className="occupant-card-list">
          {active.map((occ) => (
            <OccupantCardView key={occ.id} occupant={occ} />
          ))}
        </div>
      )}

      {former.length > 0 && (
        <details className="occupant-former-details">
          <summary>Former residents &amp; pets ({former.length})</summary>
          <div className="occupant-card-list">
            {former.map((occ) => (
              <OccupantCardView key={occ.id} occupant={occ} />
            ))}
          </div>
        </details>
      )}

      {canWrite && (
        <div className="occupants-quick-add" role="group" aria-label="Quick add household member">
          <button
            type="button"
            className="atlas-btn atlas-btn-subtle"
            onClick={() => onQuickAdd("adult")}
          >
            + Adult
          </button>
          <button
            type="button"
            className="atlas-btn atlas-btn-subtle"
            onClick={() => onQuickAdd("child")}
          >
            + Child
          </button>
          <button
            type="button"
            className="atlas-btn atlas-btn-subtle"
            onClick={() => onQuickAdd("pet")}
          >
            + Pet
          </button>
        </div>
      )}
    </section>
  );
}

export interface OccupantsEditorProps {
  occupants: Occupant[];
  onChange: (next: Occupant[]) => void;
}

export function OccupantsEditor({ occupants, onChange }: OccupantsEditorProps) {
  const baseId = useId();

  const handleAdd = (kind: OccupantKind) => {
    onChange([...occupants, createBlankOccupant(kind)]);
  };

  const handleUpdate = (index: number, patch: Partial<Occupant>) => {
    const next = occupants.map((item, idx) => (idx === index ? { ...item, ...patch } : item));
    onChange(next);
  };

  const handleRemove = (index: number) => {
    onChange(occupants.filter((_, idx) => idx !== index));
  };

  return (
    <fieldset className="form-fieldset occupants-fieldset">
      <legend>People, Children &amp; Pets</legend>
      <p className="occupants-editor-hint">
        Name is optional — use Description, Approx. Age, or Count (e.g. &ldquo;2?&rdquo;) when
        unsure.
      </p>

      {occupants.length > 0 && (
        <div className="occupant-edit-list">
          {occupants.map((occ, idx) => {
            const rowId = `${baseId}-occ-${idx}`;
            const roleLabel = occ.kind === "pet" ? "Species / Breed" : "Role / Relation";
            const rolePlaceholder =
              occ.kind === "pet"
                ? "e.g. Golden retriever, Tabby cat"
                : occ.kind === "child"
                  ? "e.g. Daughter, Older son"
                  : "e.g. Homeowner, Partner";
            const agePlaceholder =
              occ.kind === "child"
                ? "e.g. ~7, Toddler, Teen"
                : occ.kind === "pet"
                  ? "e.g. Puppy, ~5"
                  : "e.g. 40s, Retired";
            const descPlaceholder =
              occ.kind === "pet"
                ? "e.g. Small brown terrier, friendly"
                : occ.kind === "child"
                  ? "e.g. Rides red scooter"
                  : "e.g. Tall guy with blue van";

            return (
              <div
                key={occ.id}
                className="occupant-edit-card"
                data-kind={occ.kind}
                data-confidence={occ.confidence}
              >
                <div className="occupant-edit-controls-row">
                  <fieldset className="choice-pill-group">
                    <legend className="visually-hidden">Occupant type</legend>
                    {KIND_OPTIONS.map((k) => {
                      const radioId = `${rowId}-kind-${k}`;
                      return (
                        <label key={k} htmlFor={radioId} className="choice-pill">
                          <input
                            id={radioId}
                            type="radio"
                            name={`${rowId}-kind`}
                            value={k}
                            checked={occ.kind === k}
                            className="visually-hidden"
                            onChange={() => handleUpdate(idx, { kind: k })}
                          />
                          <span aria-hidden="true">{KIND_META[k].icon}</span>
                          <span>{KIND_META[k].label}</span>
                        </label>
                      );
                    })}
                  </fieldset>

                  <fieldset className="choice-pill-group">
                    <legend className="visually-hidden">Certainty level</legend>
                    {CONFIDENCE_OPTIONS.map((conf) => {
                      const radioId = `${rowId}-conf-${conf}`;
                      const meta = OCCUPANT_CONFIDENCE_LABELS[conf];
                      return (
                        <label
                          key={conf}
                          htmlFor={radioId}
                          className="choice-pill choice-pill-confidence"
                          data-confidence={conf}
                        >
                          <input
                            id={radioId}
                            type="radio"
                            name={`${rowId}-conf`}
                            value={conf}
                            checked={occ.confidence === conf}
                            className="visually-hidden"
                            onChange={() => handleUpdate(idx, { confidence: conf })}
                          />
                          <span aria-hidden="true">{meta.symbol}</span>
                          <span>{meta.shortLabel}</span>
                        </label>
                      );
                    })}
                  </fieldset>
                </div>

                <div className="form-row-2">
                  <div className="form-field">
                    <label htmlFor={`${rowId}-name`}>Name (optional)</label>
                    <input
                      id={`${rowId}-name`}
                      type="text"
                      value={occ.name ?? ""}
                      placeholder="Leave blank if unknown"
                      onChange={(e) => handleUpdate(idx, { name: e.target.value })}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor={`${rowId}-desc`}>Description / Cue</label>
                    <input
                      id={`${rowId}-desc`}
                      type="text"
                      value={occ.description ?? ""}
                      placeholder={descPlaceholder}
                      onChange={(e) => handleUpdate(idx, { description: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-row-2">
                  <div className="form-field">
                    <label htmlFor={`${rowId}-role`}>{roleLabel}</label>
                    <input
                      id={`${rowId}-role`}
                      type="text"
                      value={occ.roleOrSpecies ?? ""}
                      placeholder={rolePlaceholder}
                      onChange={(e) => handleUpdate(idx, { roleOrSpecies: e.target.value })}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor={`${rowId}-age`}>Approx. Age</label>
                    <input
                      id={`${rowId}-age`}
                      type="text"
                      value={occ.approxAge ?? ""}
                      placeholder={agePlaceholder}
                      onChange={(e) => handleUpdate(idx, { approxAge: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-row-2">
                  <div className="form-field">
                    <label htmlFor={`${rowId}-count`}>Count (if group)</label>
                    <input
                      id={`${rowId}-count`}
                      type="text"
                      value={occ.count ?? ""}
                      placeholder="e.g. 1, 2?, 2-3"
                      onChange={(e) => handleUpdate(idx, { count: e.target.value })}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor={`${rowId}-contact`}>Contact (optional)</label>
                    <input
                      id={`${rowId}-contact`}
                      type="text"
                      value={occ.contact ?? ""}
                      placeholder="Phone or email"
                      onChange={(e) => handleUpdate(idx, { contact: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-field">
                  <label htmlFor={`${rowId}-notes`}>Notes (optional)</label>
                  <input
                    id={`${rowId}-notes`}
                    type="text"
                    value={occ.notes ?? ""}
                    placeholder="e.g. Might be Steve not Dave, works shifts"
                    onChange={(e) => handleUpdate(idx, { notes: e.target.value })}
                  />
                </div>

                <div className="occupant-edit-footer">
                  <div className="form-checkbox-row">
                    <input
                      id={`${rowId}-former`}
                      type="checkbox"
                      checked={Boolean(occ.former)}
                      onChange={(e) => handleUpdate(idx, { former: e.target.checked })}
                    />
                    <label htmlFor={`${rowId}-former`}>Former / moved out</label>
                  </div>
                  <button
                    type="button"
                    className="atlas-btn atlas-btn-subtle"
                    aria-label={`Remove ${formatOccupantPrimaryLabel(occ)}`}
                    onClick={() => handleRemove(idx)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="occupants-quick-add">
        <button
          type="button"
          className="atlas-btn atlas-btn-subtle"
          onClick={() => handleAdd("adult")}
        >
          + Adult
        </button>
        <button
          type="button"
          className="atlas-btn atlas-btn-subtle"
          onClick={() => handleAdd("child")}
        >
          + Child
        </button>
        <button
          type="button"
          className="atlas-btn atlas-btn-subtle"
          onClick={() => handleAdd("pet")}
        >
          + Pet
        </button>
      </div>
    </fieldset>
  );
}
