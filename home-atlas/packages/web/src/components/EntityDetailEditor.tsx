import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import type {
  BootstrapPayload,
  CollectionDefinition,
  Entity,
  EntityFieldValue,
  EntityPosition,
  FieldSchemaItem,
  HaStateSnapshot,
  Occupant,
  OccupantKind
} from "@home-atlas/shared";
import { fetchNote, saveNote } from "../api.js";
import { HaSensorBadges } from "./HaSensorBadges.js";
import {
  OccupantsEditor,
  OccupantsView,
  areOccupantsEqual,
  cleanOccupantsForSave,
  createBlankOccupant,
  findInvalidOccupantIndex
} from "./OccupantsSection.js";

export interface EntityDetailEditorProps {
  entity: Entity | null;
  isCreating?: boolean;
  defaultPosition?: EntityPosition;
  bootstrap: BootstrapPayload;
  activeFloorId: string | null;
  isInteriorContext: boolean;
  haConnected: boolean;
  haStates: Record<string, HaStateSnapshot>;
  reloadToken: number;
  dataVersion: number;
  onBack: () => void;
  onSaveEntity: (
    collection: string,
    entity: Entity,
    options?: { create?: boolean }
  ) => Promise<Entity>;
  onDeleteEntity: (collection: string, id: string) => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
  onEntityCreated?: (entity: Entity) => void;
  onEntityDeleted?: (id: string) => void;
  onNoteLoaded?: (noteFile: string, content: string) => void;
}

interface DraftState {
  collection: string;
  id: string;
  title: string;
  shortLabel: string;
  category: string;
  layerId: string;
  tagsText: string;
  fields: Record<string, EntityFieldValue>;
  occupants: Occupant[];
  noteFile: string;
  noteContent: string;
  posX: string;
  posY: string;
  hasPosition: boolean;
}

function isSafeExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:";
  } catch {
    return false;
  }
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `md-inline-${keyCounter++}`;
    if (token.startsWith("**") && token.endsWith("**")) {
      tokens.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      tokens.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        if (isSafeExternalUrl(href.trim())) {
          tokens.push(
            <a key={key} href={href.trim()} target="_blank" rel="noopener noreferrer">
              {label}
            </a>
          );
        } else {
          tokens.push(label);
        }
      } else {
        tokens.push(token);
      }
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

function SafeMarkdownView({ content }: { content: string }) {
  const blocks = useMemo(() => {
    const lines = content.replace(/\r\n/g, "\n").split("\n");
    const nodes: React.ReactNode[] = [];
    let i = 0;
    let key = 0;

    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        i += 1;
        continue;
      }

      const headingMatch = /^(#{1,3})\s+(.*)$/.exec(line);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const inner = renderInlineMarkdown(headingMatch[2]);
        if (level === 1) nodes.push(<h4 key={key++}>{inner}</h4>);
        else if (level === 2) nodes.push(<h5 key={key++}>{inner}</h5>);
        else nodes.push(<h6 key={key++}>{inner}</h6>);
        i += 1;
        continue;
      }

      if (/^>\s?/.test(line)) {
        const quoteLines: string[] = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) {
          quoteLines.push(lines[i].replace(/^>\s?/, ""));
          i += 1;
        }
        nodes.push(
          <blockquote key={key++}>{renderInlineMarkdown(quoteLines.join(" "))}</blockquote>
        );
        continue;
      }

      if (/^[-*]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^[-*]\s+/, ""));
          i += 1;
        }
        nodes.push(
          <ul key={key++}>
            {items.map((item, idx) => (
              <li key={idx}>{renderInlineMarkdown(item)}</li>
            ))}
          </ul>
        );
        continue;
      }

      if (/^\d+\.\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\d+\.\s+/, ""));
          i += 1;
        }
        nodes.push(
          <ol key={key++}>
            {items.map((item, idx) => (
              <li key={idx}>{renderInlineMarkdown(item)}</li>
            ))}
          </ol>
        );
        continue;
      }

      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,3})\s+/.test(lines[i]) &&
        !/^>\s?/.test(lines[i]) &&
        !/^[-*]\s+/.test(lines[i]) &&
        !/^\d+\.\s+/.test(lines[i])
      ) {
        paraLines.push(lines[i]);
        i += 1;
      }
      nodes.push(
        <p key={key++}>
          {paraLines.map((pl, idx) => (
            <Fragment key={idx}>
              {idx > 0 ? " " : null}
              {renderInlineMarkdown(pl)}
            </Fragment>
          ))}
        </p>
      );
    }

    return nodes;
  }, [content]);

  return <div className="markdown-preview">{blocks}</div>;
}

function slugifyId(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function buildDraftFromEntity(entity: Entity, noteContent: string): DraftState {
  return {
    collection: entity.collection,
    id: entity.id,
    title: entity.title,
    shortLabel: entity.shortLabel,
    category: entity.category,
    layerId: entity.layerId,
    tagsText: entity.tags.join(", "),
    fields: { ...entity.fields },
    occupants: (entity.occupants ?? []).map((o) => ({ ...o })),
    noteFile: entity.noteFile ?? "",
    noteContent,
    posX: entity.position ? String(Number(entity.position.x.toFixed(4))) : "0.5",
    posY: entity.position ? String(Number(entity.position.y.toFixed(4))) : "0.5",
    hasPosition: Boolean(entity.position)
  };
}

function defaultLayerForCollection(
  col: CollectionDefinition | undefined,
  bootstrap: BootstrapPayload,
  activeFloorId: string | null,
  isInteriorContext: boolean
): string {
  const baseLayerId =
    bootstrap.layers.find((l) => l.id === bootstrap.manifest.defaultLayerId)?.id ??
    bootstrap.layers[0]?.id ??
    "street";
  const interiorLayerId =
    activeFloorId ??
    bootstrap.layers.find((l) => l.levelGroup === "interior")?.id ??
    baseLayerId;

  if (!col) {
    return isInteriorContext ? interiorLayerId : baseLayerId;
  }
  if (col.layerScope === "interior") return interiorLayerId;
  if (col.layerScope === "street") return baseLayerId;
  return isInteriorContext ? interiorLayerId : baseLayerId;
}

function buildCreateDraft(
  bootstrap: BootstrapPayload,
  activeFloorId: string | null,
  isInteriorContext: boolean,
  defaultPosition?: EntityPosition
): DraftState {
  const collections = bootstrap.manifest.collections;
  const preferredCol =
    collections.find((c) =>
      isInteriorContext ? c.layerScope === "interior" : c.layerScope === "street"
    ) ?? collections[0];
  const layerId = defaultLayerForCollection(
    preferredCol,
    bootstrap,
    activeFloorId,
    isInteriorContext
  );
  const pos = defaultPosition ?? { x: 0.5, y: 0.5 };

  return {
    collection: preferredCol?.id ?? "houses",
    id: "",
    title: "",
    shortLabel: "",
    category: preferredCol?.id === "rooms" ? "room" : "general",
    layerId,
    tagsText: "",
    fields: {},
    occupants: [],
    noteFile: "",
    noteContent: "",
    posX: String(Number(pos.x.toFixed(4))),
    posY: String(Number(pos.y.toFixed(4))),
    hasPosition: true
  };
}

function areFieldsEqual(
  a: Record<string, EntityFieldValue>,
  b: Record<string, EntityFieldValue>
): boolean {
  const aKeys = Object.keys(a).filter((k) => a[k] !== "");
  const bKeys = Object.keys(b).filter((k) => b[k] !== "");
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((k) => a[k] === b[k]);
}

function normalizeNoteName(noteFile: string): string {
  return noteFile.trim().replace(/^\/+/, "").replace(/^notes\//, "");
}

export function EntityDetailEditor({
  entity,
  isCreating = false,
  defaultPosition,
  bootstrap,
  activeFloorId,
  isInteriorContext,
  haConnected,
  haStates,
  reloadToken,
  dataVersion,
  onBack,
  onSaveEntity,
  onDeleteEntity,
  onDirtyChange,
  onEntityCreated,
  onEntityDeleted,
  onNoteLoaded
}: EntityDetailEditorProps) {
  const formId = useId();
  const [createdEntity, setCreatedEntity] = useState<Entity | null>(null);
  const effectiveEntity = entity ?? createdEntity;
  const effectiveCreating = isCreating && !createdEntity;

  const [isEditing, setIsEditing] = useState(isCreating);
  const [loadedNoteContent, setLoadedNoteContent] = useState("");
  const [noteLoading, setNoteLoading] = useState(false);
  const [noteHydrated, setNoteHydrated] = useState<boolean>(
    () => effectiveCreating || !effectiveEntity?.noteFile
  );
  const [noteLoadError, setNoteLoadError] = useState<string | null>(null);

  const [formState, setFormState] = useState<{ draft: DraftState; baseline: DraftState }>(() => {
    const initial = effectiveEntity
      ? buildDraftFromEntity(effectiveEntity, "")
      : buildCreateDraft(bootstrap, activeFloorId, isInteriorContext, defaultPosition);
    return { draft: initial, baseline: initial };
  });
  const { draft, baseline } = formState;
  const setDraft = (updater: DraftState | ((prev: DraftState) => DraftState)) => {
    setFormState((prev) => ({
      ...prev,
      draft: typeof updater === "function" ? updater(prev.draft) : updater
    }));
  };

  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [customKeyInput, setCustomKeyInput] = useState("");
  const [customValInput, setCustomValInput] = useState("");

  const syncedReloadTokenRef = useRef<number>(reloadToken);
  const pendingCreateIdRef = useRef<string | null>(null);
  const skipNextNoteFetchRef = useRef<{
    noteFile: string;
    content: string;
    dataVersion: number;
  } | null>(null);
  const lastNoteFetchTriggerRef = useRef<{
    entityId: string | undefined;
    noteFile: string | undefined;
    reloadToken: number;
    dataVersion: number;
  } | null>(null);
  const noteHydratedRef = useRef<boolean>(noteHydrated);
  noteHydratedRef.current = noteHydrated;

  const isDirty = useMemo(() => {
    if (!isEditing) return false;
    if (effectiveCreating) {
      return (
        draft.title.trim().length > 0 ||
        draft.shortLabel.trim().length > 0 ||
        draft.tagsText.trim().length > 0 ||
        draft.noteContent.trim().length > 0 ||
        draft.occupants.length > 0 ||
        Object.keys(draft.fields).length > 0
      );
    }
    return (
      draft.title !== baseline.title ||
      draft.shortLabel !== baseline.shortLabel ||
      draft.category !== baseline.category ||
      draft.layerId !== baseline.layerId ||
      draft.tagsText !== baseline.tagsText ||
      draft.noteContent !== baseline.noteContent ||
      draft.posX !== baseline.posX ||
      draft.posY !== baseline.posY ||
      draft.hasPosition !== baseline.hasPosition ||
      !areFieldsEqual(draft.fields, baseline.fields) ||
      !areOccupantsEqual(draft.occupants, baseline.occupants)
    );
  }, [baseline, draft, effectiveCreating, isEditing]);

  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange(false);
    };
  }, [onDirtyChange]);

  // Sync form when explicit reload occurs or non-dirty background update arrives.
  useEffect(() => {
    const reloadChanged = reloadToken !== syncedReloadTokenRef.current;

    if (effectiveCreating) {
      if (reloadChanged) {
        syncedReloadTokenRef.current = reloadToken;
        pendingCreateIdRef.current = null;
        const fresh = buildCreateDraft(
          bootstrap,
          activeFloorId,
          isInteriorContext,
          defaultPosition
        );
        setFormState({ draft: fresh, baseline: fresh });
        setLoadedNoteContent("");
        setNoteHydrated(true);
        setIsEditing(true);
        setSaveError(null);
        setConfirmDelete(false);
      }
      return;
    }

    if (!effectiveEntity) return;

    if (reloadChanged) {
      syncedReloadTokenRef.current = reloadToken;
      const fresh = buildDraftFromEntity(effectiveEntity, "");
      setFormState({ draft: fresh, baseline: fresh });
      setLoadedNoteContent("");
      setNoteHydrated(!effectiveEntity.noteFile);
      setSaveError(null);
      setConfirmDelete(false);
    } else if (!isDirtyRef.current) {
      const fresh = buildDraftFromEntity(effectiveEntity, loadedNoteContent);
      setFormState({ draft: fresh, baseline: fresh });
    }
  }, [
    activeFloorId,
    bootstrap,
    defaultPosition,
    effectiveCreating,
    effectiveEntity,
    isInteriorContext,
    loadedNoteContent,
    reloadToken
  ]);

  // Fetch Markdown note when viewing an entity with noteFile, after manual reload, or on clean SSE dataVersion bump.
  useEffect(() => {
    if (effectiveCreating || !effectiveEntity?.noteFile) {
      lastNoteFetchTriggerRef.current = {
        entityId: effectiveEntity?.id,
        noteFile: effectiveEntity?.noteFile,
        reloadToken,
        dataVersion
      };
      setLoadedNoteContent("");
      setNoteLoading(false);
      setNoteHydrated(true);
      setNoteLoadError(null);
      return;
    }

    const noteFile = effectiveEntity.noteFile;
    const prevTrigger = lastNoteFetchTriggerRef.current;
    const identityOrReloadChanged =
      !prevTrigger ||
      prevTrigger.entityId !== effectiveEntity.id ||
      prevTrigger.noteFile !== noteFile ||
      prevTrigger.reloadToken !== reloadToken;

    lastNoteFetchTriggerRef.current = {
      entityId: effectiveEntity.id,
      noteFile,
      reloadToken,
      dataVersion
    };

    const skipInfo = skipNextNoteFetchRef.current;
    if (
      skipInfo &&
      skipInfo.noteFile === noteFile &&
      skipInfo.dataVersion === dataVersion &&
      identityOrReloadChanged
    ) {
      skipNextNoteFetchRef.current = null;
      setLoadedNoteContent(skipInfo.content);
      setNoteLoading(false);
      setNoteHydrated(true);
      setNoteLoadError(null);
      return;
    }

    if (!identityOrReloadChanged && isDirtyRef.current && noteHydratedRef.current) {
      return;
    }

    let cancelled = false;
    setNoteLoading(true);
    setNoteHydrated(false);
    setNoteLoadError(null);

    fetchNote(noteFile)
      .then((res) => {
        if (cancelled) return;
        setLoadedNoteContent(res.content);
        setNoteHydrated(true);
        onNoteLoaded?.(noteFile, res.content);
        setFormState((prev) => {
          if (prev.draft.noteContent !== prev.baseline.noteContent) {
            return prev;
          }
          return {
            draft: { ...prev.draft, noteContent: res.content },
            baseline: { ...prev.baseline, noteContent: res.content }
          };
        });
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        // Missing note file on disk is non-fatal; user can create it on save.
        if (msg.toLowerCase().includes("not found") || msg.includes("404")) {
          setLoadedNoteContent("");
          setNoteHydrated(true);
        } else {
          setNoteLoadError(msg);
        }
      })
      .finally(() => {
        if (!cancelled) setNoteLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [dataVersion, effectiveCreating, effectiveEntity?.id, effectiveEntity?.noteFile, onNoteLoaded, reloadToken]);

  const activeCollection = useMemo(() => {
    const colId = effectiveCreating
      ? draft.collection
      : (effectiveEntity?.collection ?? draft.collection);
    return bootstrap.manifest.collections.find((c) => c.id === colId) ?? null;
  }, [bootstrap.manifest.collections, draft.collection, effectiveCreating, effectiveEntity?.collection]);

  const schemaFields: FieldSchemaItem[] = activeCollection?.fieldSchema ?? [];
  const schemaKeys = useMemo(() => new Set(schemaFields.map((f) => f.key)), [schemaFields]);

  const extraFieldKeys = useMemo(() => {
    const source = isEditing ? draft.fields : (effectiveEntity?.fields ?? {});
    return Object.keys(source).filter((key) => !schemaKeys.has(key));
  }, [draft.fields, effectiveEntity?.fields, isEditing, schemaKeys]);

  const layerLabel = useMemo(() => {
    const id = isEditing ? draft.layerId : (effectiveEntity?.layerId ?? draft.layerId);
    return bootstrap.layers.find((l) => l.id === id)?.label ?? id;
  }, [bootstrap.layers, draft.layerId, effectiveEntity?.layerId, isEditing]);

  const handleCollectionChange = (newCollectionId: string) => {
    const col = bootstrap.manifest.collections.find((c) => c.id === newCollectionId);
    const nextLayerId = defaultLayerForCollection(
      col,
      bootstrap,
      activeFloorId,
      isInteriorContext
    );
    setDraft((prev) => ({
      ...prev,
      collection: newCollectionId,
      layerId: nextLayerId,
      category: newCollectionId === "rooms" ? "room" : newCollectionId
    }));
  };

  const handleFieldChange = (key: string, value: EntityFieldValue) => {
    setDraft((prev) => ({
      ...prev,
      fields: {
        ...prev.fields,
        [key]: value
      }
    }));
  };

  const handleAddCustomField = () => {
    const key = customKeyInput.trim();
    if (!key) return;
    handleFieldChange(key, customValInput);
    setCustomKeyInput("");
    setCustomValInput("");
  };

  const handleRemoveCustomField = (key: string) => {
    setDraft((prev) => {
      const nextFields = { ...prev.fields };
      delete nextFields[key];
      return { ...prev, fields: nextFields };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);

    const trimmedTitle = draft.title.trim();
    if (!trimmedTitle) {
      setSaveError("Title is required.");
      return;
    }

    const invalidOccIdx = findInvalidOccupantIndex(draft.occupants);
    if (invalidOccIdx >= 0) {
      setSaveError(
        `Person/pet entry #${invalidOccIdx + 1} needs at least a Name, Description, or Role/Species (or remove it).`
      );
      return;
    }

    const cleanedOccupants = cleanOccupantsForSave(draft.occupants);

    const trimmedShort = draft.shortLabel.trim() || trimmedTitle.slice(0, 18);
    const targetCollection = effectiveCreating
      ? draft.collection
      : (effectiveEntity?.collection ?? draft.collection);

    const generatedId =
      effectiveEntity?.id ??
      (draft.id.trim() ||
        pendingCreateIdRef.current ||
        `${targetCollection}-${slugifyId(trimmedTitle) || "item"}-${Date.now().toString(36)}`);
    if (effectiveCreating) {
      pendingCreateIdRef.current = generatedId;
    }

    const parsedTags = draft.tagsText
      .split(",")
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    const cleanedFields: Record<string, EntityFieldValue> = {};
    for (const [key, val] of Object.entries(draft.fields)) {
      if (typeof val === "string") {
        if (val.trim().length > 0 || schemaKeys.has(key)) {
          cleanedFields[key] = val;
        }
      } else if (typeof val === "number" && Number.isFinite(val)) {
        cleanedFields[key] = val;
      } else if (typeof val === "boolean") {
        cleanedFields[key] = val;
      }
    }

    let position: EntityPosition | undefined = effectiveEntity?.position;
    if (draft.hasPosition) {
      const x = Number(draft.posX);
      const y = Number(draft.posY);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        position = {
          x: Math.min(1, Math.max(0, x)),
          y: Math.min(1, Math.max(0, y))
        };
      }
    } else {
      position = undefined;
    }

    const noteRequiresHydration = !effectiveCreating && Boolean(effectiveEntity?.noteFile);
    const canWriteNote = !noteRequiresHydration || noteHydrated;
    const noteChanged = canWriteNote && draft.noteContent !== baseline.noteContent;
    const hasNoteContent = draft.noteContent.trim().length > 0;
    let targetNoteFile = effectiveEntity?.noteFile ?? draft.noteFile;
    if (!targetNoteFile && canWriteNote && (noteChanged || hasNoteContent)) {
      targetNoteFile = `notes/${generatedId}.md`;
    }

    const shouldWriteNote = Boolean(
      targetNoteFile && canWriteNote && (effectiveCreating ? hasNoteContent : noteChanged)
    );

    const nextEntity: Entity = {
      ...(effectiveEntity ?? {}),
      id: generatedId,
      collection: targetCollection,
      title: trimmedTitle,
      shortLabel: trimmedShort,
      layerId: draft.layerId,
      ...(position ? { position } : {}),
      category: draft.category.trim() || "general",
      tags: parsedTags,
      fields: cleanedFields,
      ...(cleanedOccupants.length > 0 ? { occupants: cleanedOccupants } : {}),
      ...(targetNoteFile ? { noteFile: targetNoteFile } : {}),
      updatedAt: new Date().toISOString()
    };
    if (cleanedOccupants.length === 0) {
      delete nextEntity.occupants;
    }

    setSaving(true);
    try {
      let latestNoteContent = loadedNoteContent;
      if (shouldWriteNote && targetNoteFile) {
        const savedNote = await saveNote(normalizeNoteName(targetNoteFile), draft.noteContent);
        latestNoteContent = savedNote.content;
        skipNextNoteFetchRef.current = {
          noteFile: targetNoteFile,
          content: savedNote.content,
          dataVersion
        };
        setLoadedNoteContent(savedNote.content);
        setNoteHydrated(true);
        onNoteLoaded?.(targetNoteFile, savedNote.content);
      }

      const saved = await onSaveEntity(targetCollection, nextEntity, { create: effectiveCreating });
      if (effectiveCreating) {
        setCreatedEntity(saved);
        pendingCreateIdRef.current = null;
      }

      const finalNoteContent = canWriteNote ? draft.noteContent : latestNoteContent;
      const nextBaseline = buildDraftFromEntity(saved, finalNoteContent);
      setFormState({ draft: nextBaseline, baseline: nextBaseline });
      setIsEditing(false);
      onDirtyChange(false);

      if (effectiveCreating) {
        onEntityCreated?.(saved);
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEdit = () => {
    setSaveError(null);
    if (effectiveCreating) {
      onDirtyChange(false);
      onBack();
      return;
    }
    setFormState((prev) => ({ draft: prev.baseline, baseline: prev.baseline }));
    setIsEditing(false);
    onDirtyChange(false);
  };

  const handleDelete = async () => {
    if (!effectiveEntity) return;
    setDeleting(true);
    setSaveError(null);
    try {
      await onDeleteEntity(effectiveEntity.collection, effectiveEntity.id);
      onDirtyChange(false);
      onEntityDeleted?.(effectiveEntity.id);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
      setDeleting(false);
    }
  };

  const canWrite = bootstrap.capabilities.writable;
  const noteBlocked = !effectiveCreating && Boolean(effectiveEntity?.noteFile) && !noteHydrated;
  const showOccupantsInView = Boolean(
    effectiveEntity &&
      (effectiveEntity.collection === "houses" ||
        (effectiveEntity.occupants && effectiveEntity.occupants.length > 0))
  );
  const showOccupantsInEdit =
    draft.collection === "houses" ||
    effectiveEntity?.collection === "houses" ||
    draft.occupants.length > 0;

  const handleQuickAddOccupant = (kind: OccupantKind) => {
    if (!effectiveEntity) return;
    const base = buildDraftFromEntity(effectiveEntity, loadedNoteContent);
    const nextDraft: DraftState = {
      ...base,
      occupants: [...base.occupants, createBlankOccupant(kind)]
    };
    setFormState({ draft: nextDraft, baseline: base });
    setIsEditing(true);
  };

  return (
    <div className="entity-inspector">
      <div className="inspector-nav">
        <button type="button" className="atlas-btn atlas-btn-subtle" onClick={onBack}>
          ← Back to Overview
        </button>

        {!effectiveCreating && !isEditing && canWrite && effectiveEntity && (
          <button
            type="button"
            className="atlas-btn atlas-btn-primary"
            onClick={() => {
              const fresh = buildDraftFromEntity(effectiveEntity, loadedNoteContent);
              setFormState({ draft: fresh, baseline: fresh });
              setIsEditing(true);
            }}
          >
            Edit
          </button>
        )}
      </div>

      {!isEditing && effectiveEntity ? (
        <article className="entity-view">
          <header className="entity-view-header">
            <div className="entity-badges">
              <span className="atlas-chip">{activeCollection?.label ?? effectiveEntity.collection}</span>
              <span className="atlas-chip atlas-chip-muted">{layerLabel}</span>
              {effectiveEntity.isHome && <span className="atlas-chip atlas-chip-home">Home</span>}
            </div>
            <h2 className="entity-title">{effectiveEntity.title}</h2>
            {effectiveEntity.tags.length > 0 && (
              <div className="entity-tags" aria-label="Tags">
                {effectiveEntity.tags.map((tag) => (
                  <span key={tag} className="entity-tag">
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </header>

          {effectiveEntity.haEntities && effectiveEntity.haEntities.length > 0 && (
            <section className="entity-section" aria-label="Live sensors">
              <h3 className="entity-section-heading">Home Assistant</h3>
              <HaSensorBadges
                haEntities={effectiveEntity.haEntities}
                haConnected={haConnected}
                states={haStates}
              />
            </section>
          )}

          {showOccupantsInView && (
            <OccupantsView
              occupants={effectiveEntity.occupants}
              canWrite={canWrite}
              onQuickAdd={handleQuickAddOccupant}
            />
          )}

          {(schemaFields.length > 0 || extraFieldKeys.length > 0) && (
            <section className="entity-section" aria-label="Details">
              <h3 className="entity-section-heading">Details</h3>
              <dl className="entity-fields-dl">
                {schemaFields.map((item) => {
                  const val = effectiveEntity.fields[item.key];
                  if (val === undefined || val === "") return null;
                  return (
                    <div key={item.key} className="entity-field-row">
                      <dt>{item.label}</dt>
                      <dd>
                        {item.type === "boolean" ? (
                          val ? "Yes" : "No"
                        ) : item.type === "url" &&
                          typeof val === "string" &&
                          isSafeExternalUrl(val) ? (
                          <a href={val} target="_blank" rel="noopener noreferrer">
                            {val}
                          </a>
                        ) : item.type === "phone" && typeof val === "string" ? (
                          <a href={`tel:${val}`}>{val}</a>
                        ) : item.type === "email" && typeof val === "string" ? (
                          <a href={`mailto:${val}`}>{val}</a>
                        ) : (
                          String(val)
                        )}
                      </dd>
                    </div>
                  );
                })}
                {extraFieldKeys.map((key) => {
                  const val = effectiveEntity.fields[key];
                  if (val === undefined || val === "") return null;
                  return (
                    <div key={key} className="entity-field-row">
                      <dt>{key}</dt>
                      <dd>{typeof val === "boolean" ? (val ? "Yes" : "No") : String(val)}</dd>
                    </div>
                  );
                })}
              </dl>
            </section>
          )}

          <section className="entity-section" aria-label="Notes">
            <h3 className="entity-section-heading">Notes</h3>
            {noteLoading ? (
              <p className="atlas-muted-text">Loading notes…</p>
            ) : noteLoadError ? (
              <p className="atlas-inline-error" role="alert">
                {noteLoadError}
              </p>
            ) : loadedNoteContent.trim().length > 0 ? (
              <SafeMarkdownView content={loadedNoteContent} />
            ) : (
              <p className="atlas-muted-text">
                No Markdown notes yet.{canWrite ? " Click Edit to add notes." : ""}
              </p>
            )}
          </section>
        </article>
      ) : (
        <form className="entity-edit-form" onSubmit={(e) => void handleSave(e)}>
          <h2 className="entity-form-heading">
            {effectiveCreating ? "Add New Item" : `Edit ${effectiveEntity?.title ?? "Item"}`}
          </h2>

          {effectiveCreating && (
            <div className="form-field">
              <label htmlFor={`${formId}-collection`}>Collection</label>
              <select
                id={`${formId}-collection`}
                value={draft.collection}
                onChange={(e) => handleCollectionChange(e.target.value)}
              >
                {bootstrap.manifest.collections.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="form-field">
            <label htmlFor={`${formId}-title`}>Title</label>
            <input
              id={`${formId}-title`}
              type="text"
              required
              value={draft.title}
              onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
            />
          </div>

          <div className="form-row-2">
            <div className="form-field">
              <label htmlFor={`${formId}-shortLabel`}>Pin Label</label>
              <input
                id={`${formId}-shortLabel`}
                type="text"
                value={draft.shortLabel}
                placeholder="e.g. No. 14"
                onChange={(e) => setDraft((prev) => ({ ...prev, shortLabel: e.target.value }))}
              />
            </div>

            <div className="form-field">
              <label htmlFor={`${formId}-category`}>Category</label>
              <input
                id={`${formId}-category`}
                type="text"
                value={draft.category}
                onChange={(e) => setDraft((prev) => ({ ...prev, category: e.target.value }))}
              />
            </div>
          </div>

          <div className="form-field">
            <label htmlFor={`${formId}-layer`}>Layer</label>
            <select
              id={`${formId}-layer`}
              value={draft.layerId}
              onChange={(e) => setDraft((prev) => ({ ...prev, layerId: e.target.value }))}
            >
              {bootstrap.layers.map((layer) => (
                <option key={layer.id} value={layer.id}>
                  {layer.label}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor={`${formId}-tags`}>Tags (comma-separated)</label>
            <input
              id={`${formId}-tags`}
              type="text"
              value={draft.tagsText}
              placeholder="solar, boiler, north-side"
              onChange={(e) => setDraft((prev) => ({ ...prev, tagsText: e.target.value }))}
            />
          </div>

          {showOccupantsInEdit && (
            <OccupantsEditor
              occupants={draft.occupants}
              onChange={(next) => setDraft((prev) => ({ ...prev, occupants: next }))}
            />
          )}

          <fieldset className="form-fieldset">
            <legend>Fields</legend>
            {schemaFields.map((schema) => {
              const inputId = `${formId}-field-${schema.key}`;
              const val = draft.fields[schema.key];
              if (schema.type === "boolean") {
                return (
                  <div key={schema.key} className="form-checkbox-row">
                    <input
                      id={inputId}
                      type="checkbox"
                      checked={Boolean(val)}
                      onChange={(e) => handleFieldChange(schema.key, e.target.checked)}
                    />
                    <label htmlFor={inputId}>{schema.label}</label>
                  </div>
                );
              }
              if (schema.type === "textarea") {
                return (
                  <div key={schema.key} className="form-field">
                    <label htmlFor={inputId}>{schema.label}</label>
                    <textarea
                      id={inputId}
                      rows={3}
                      value={val === undefined ? "" : String(val)}
                      onChange={(e) => handleFieldChange(schema.key, e.target.value)}
                    />
                  </div>
                );
              }
              if (schema.type === "number") {
                return (
                  <div key={schema.key} className="form-field">
                    <label htmlFor={inputId}>{schema.label}</label>
                    <input
                      id={inputId}
                      type="number"
                      value={val === undefined ? "" : String(val)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        handleFieldChange(schema.key, raw === "" ? "" : Number(raw));
                      }}
                    />
                  </div>
                );
              }
              const inputType =
                schema.type === "phone"
                  ? "tel"
                  : schema.type === "url" || schema.type === "email" || schema.type === "date"
                    ? schema.type
                    : "text";
              return (
                <div key={schema.key} className="form-field">
                  <label htmlFor={inputId}>{schema.label}</label>
                  <input
                    id={inputId}
                    type={inputType}
                    value={val === undefined ? "" : String(val)}
                    onChange={(e) => handleFieldChange(schema.key, e.target.value)}
                  />
                </div>
              );
            })}

            {extraFieldKeys.map((key) => {
              const inputId = `${formId}-extra-${key}`;
              const val = draft.fields[key];
              return (
                <div key={key} className="form-extra-row">
                  <div className="form-field">
                    <label htmlFor={inputId}>{key}</label>
                    <input
                      id={inputId}
                      type="text"
                      value={val === undefined ? "" : String(val)}
                      onChange={(e) => handleFieldChange(key, e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="atlas-btn atlas-btn-subtle"
                    aria-label={`Remove ${key}`}
                    onClick={() => handleRemoveCustomField(key)}
                  >
                    ✕
                  </button>
                </div>
              );
            })}

            <div className="form-add-custom">
              <input
                type="text"
                aria-label="New field name"
                placeholder="Custom key"
                value={customKeyInput}
                onChange={(e) => setCustomKeyInput(e.target.value)}
              />
              <input
                type="text"
                aria-label="New field value"
                placeholder="Value"
                value={customValInput}
                onChange={(e) => setCustomValInput(e.target.value)}
              />
              <button
                type="button"
                className="atlas-btn atlas-btn-subtle"
                onClick={handleAddCustomField}
              >
                + Field
              </button>
            </div>
          </fieldset>

          <div className="form-field">
            <label htmlFor={`${formId}-note`}>Markdown Note</label>
            <textarea
              id={`${formId}-note`}
              rows={6}
              disabled={noteBlocked}
              value={draft.noteContent}
              placeholder={
                noteBlocked ? "Loading note…" : "# Notes\nWrite Markdown notes here…"
              }
              onChange={(e) => setDraft((prev) => ({ ...prev, noteContent: e.target.value }))}
            />
          </div>

          {saveError && (
            <p className="atlas-inline-error" role="alert">
              {saveError}
            </p>
          )}

          <div className="form-actions">
            <button
              type="submit"
              className="atlas-btn atlas-btn-primary"
              disabled={saving || (noteBlocked && noteLoading)}
            >
              {saving ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              className="atlas-btn atlas-btn-subtle"
              disabled={saving}
              onClick={handleCancelEdit}
            >
              Cancel
            </button>

            {!effectiveCreating && effectiveEntity && (
              <div className="form-delete-group">
                {!confirmDelete ? (
                  <button
                    type="button"
                    className="atlas-btn atlas-btn-danger"
                    disabled={saving || deleting}
                    onClick={() => setConfirmDelete(true)}
                  >
                    Delete
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="atlas-btn atlas-btn-danger"
                      disabled={deleting}
                      onClick={() => void handleDelete()}
                    >
                      {deleting ? "Deleting…" : "Confirm Delete"}
                    </button>
                    <button
                      type="button"
                      className="atlas-btn atlas-btn-subtle"
                      disabled={deleting}
                      onClick={() => setConfirmDelete(false)}
                    >
                      Keep
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
