import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  getOccupantSearchText,
  summarizeOccupants,
  type BootstrapPayload,
  type Entity
} from "@home-atlas/shared";

export interface SearchPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  bootstrap: BootstrapPayload;
  notePreviews?: Record<string, string>;
  onSelectResult: (entity: Entity) => void;
}

interface SearchMatch {
  entity: Entity;
  collectionLabel: string;
  layerLabel: string;
  snippet: string;
}

function normalizeNoteKey(noteFile?: string): string {
  if (!noteFile) return "";
  return noteFile.trim().replace(/^\/+/, "").replace(/^notes\//, "");
}

function buildSnippet(entity: Entity, noteContent?: string): string {
  const parts: string[] = [];
  const occSummary = summarizeOccupants(entity.occupants);
  if (occSummary.namesPreview) {
    parts.push(occSummary.namesPreview);
  } else if (entity.fields.residents) {
    parts.push(String(entity.fields.residents));
  }
  if (entity.fields.location) parts.push(String(entity.fields.location));
  if (entity.fields.collectionDay) parts.push(String(entity.fields.collectionDay));
  if (entity.fields.dimensions) parts.push(String(entity.fields.dimensions));
  if (entity.fields.address) parts.push(String(entity.fields.address));
  if (parts.length === 0) {
    const firstField = Object.values(entity.fields).find(
      (val) => typeof val === "string" && val.trim().length > 0
    );
    if (firstField !== undefined) {
      parts.push(String(firstField));
    }
  }
  if (parts.length === 0 && noteContent) {
    parts.push(noteContent.replace(/^#+\s*/gm, "").slice(0, 80));
  }
  return parts.join(" · ");
}

export function SearchPalette({
  isOpen,
  onClose,
  bootstrap,
  notePreviews = {},
  onSelectResult
}: SearchPaletteProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const collectionMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const col of bootstrap.manifest.collections) {
      map.set(col.id, col.label);
    }
    return map;
  }, [bootstrap.manifest.collections]);

  const layerMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const layer of bootstrap.layers) {
      map.set(layer.id, layer.label);
    }
    return map;
  }, [bootstrap.layers]);

  const allEntries = useMemo<SearchMatch[]>(() => {
    const results: SearchMatch[] = [];
    for (const [collectionId, list] of Object.entries(bootstrap.entities)) {
      const collectionLabel = collectionMap.get(collectionId) ?? collectionId;
      for (const entity of list) {
        const layerLabel = layerMap.get(entity.layerId) ?? entity.layerId;
        const noteContent = notePreviews[normalizeNoteKey(entity.noteFile)];
        results.push({
          entity,
          collectionLabel,
          layerLabel,
          snippet: buildSnippet(entity, noteContent)
        });
      }
    }
    return results;
  }, [bootstrap.entities, collectionMap, layerMap, notePreviews]);

  const filteredResults = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return allEntries.slice(0, 12);
    }
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return allEntries.filter(({ entity, collectionLabel, layerLabel }) => {
      const noteContent = notePreviews[normalizeNoteKey(entity.noteFile)] ?? "";
      const haystack = [
        entity.title,
        entity.shortLabel,
        entity.id,
        entity.category,
        collectionLabel,
        layerLabel,
        entity.noteFile ?? "",
        noteContent,
        getOccupantSearchText(entity.occupants),
        ...entity.tags,
        ...Object.entries(entity.fields).flatMap(([k, v]) => [k, String(v)])
      ]
        .join(" ")
        .toLowerCase();

      return tokens.every((token) => haystack.includes(token));
    });
  }, [allEntries, notePreviews, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      setQuery("");
      setActiveIndex(0);
      if (typeof dialog.showModal === "function") {
        if (!dialog.open) {
          dialog.showModal();
        }
      } else {
        dialog.setAttribute("open", "");
      }
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    } else {
      if (typeof dialog.close === "function") {
        if (dialog.open) {
          dialog.close();
        }
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      onClose();
    };
    const handleCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };

    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("cancel", handleCancel);

    // Light-dismiss fallback for browsers without native closedby="any" support.
    let pressedOutside = false;
    const isOutside = (clientX: number, clientY: number) => {
      const rect = dialog.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return false;
      return (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      );
    };
    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e.clientX, e.clientY);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e.clientX, e.clientY)) {
        onClose();
      }
      pressedOutside = false;
    };

    const needsFallback =
      typeof HTMLDialogElement !== "undefined" &&
      !("closedBy" in HTMLDialogElement.prototype);
    if (needsFallback) {
      dialog.addEventListener("pointerdown", handlePointerDown);
      dialog.addEventListener("pointerup", handlePointerUp);
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("cancel", handleCancel);
      if (needsFallback) {
        dialog.removeEventListener("pointerdown", handlePointerDown);
        dialog.removeEventListener("pointerup", handlePointerUp);
      }
    };
  }, [onClose]);

  const handleSelect = (entity: Entity) => {
    onSelectResult(entity);
    onClose();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) =>
        filteredResults.length === 0 ? 0 : (prev + 1) % filteredResults.length
      );
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        filteredResults.length === 0
          ? 0
          : (prev - 1 + filteredResults.length) % filteredResults.length
      );
      return;
    }
    if (e.key === "Enter" && filteredResults[activeIndex]) {
      e.preventDefault();
      handleSelect(filteredResults[activeIndex].entity);
    }
  };

  const dialogProps = { closedby: "any" } as Record<string, string>;

  return (
    <dialog
      ref={dialogRef}
      {...dialogProps}
      aria-labelledby={titleId}
      className="search-palette-dialog"
    >
      {isOpen && (
        <div className="search-palette-surface">
          <div className="search-palette-header">
            <h1 id={titleId} className="search-palette-title">
              Search Home Atlas
            </h1>
            <button
              type="button"
              className="atlas-btn atlas-btn-subtle"
              onClick={onClose}
              aria-label="Close search"
            >
              Esc
            </button>
          </div>

          <div className="search-palette-input-wrap">
            <input
              ref={inputRef}
              type="search"
              className="search-palette-input"
              aria-label="Search houses, rooms, utilities, tags, or notes"
              placeholder="Search houses, neighbours, rooms, utilities, tags, notes…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              autoFocus
            />
          </div>

          <ul className="search-palette-results" aria-label="Search results">
            {filteredResults.length === 0 ? (
              <li className="search-palette-empty">
                No matching items for &ldquo;{query.trim()}&rdquo;.
              </li>
            ) : (
              filteredResults.map((match, idx) => {
                const { entity, collectionLabel, layerLabel, snippet } = match;
                const isActive = idx === activeIndex;
                return (
                  <li key={entity.id}>
                    <button
                      type="button"
                      className="search-result-btn"
                      data-active={isActive ? "true" : "false"}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(entity)}
                    >
                      <div className="search-result-main">
                        <span className="search-result-title">{entity.title}</span>
                        {snippet && <span className="search-result-snippet">{snippet}</span>}
                      </div>
                      <div className="search-result-meta">
                        <span className="atlas-chip">{collectionLabel}</span>
                        <span className="atlas-chip atlas-chip-muted">{layerLabel}</span>
                      </div>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </dialog>
  );
}
