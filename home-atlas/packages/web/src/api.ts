import type {
  BootstrapPayload,
  Entity,
  HaStatesResponse,
  LayerAnchor,
  LayerDefinition
} from "@home-atlas/shared";

export interface DataPackChangeEvent {
  at: string;
  path: string;
}

export interface NoteResponse {
  name: string;
  content: string;
}

export interface DeleteEntityResponse {
  ok: boolean;
  id: string;
  collection: string;
}

export type DataPackImportMode = "merge" | "replace";

export interface ImportDataPackResponse {
  ok: boolean;
  mode: DataPackImportMode;
  filesImported: string[];
  bootstrap: BootstrapPayload;
}

export interface UploadAssetResponse {
  ok: boolean;
  asset: string;
  bytes: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly details?: string[];

  constructor(message: string, status: number, details?: string[]) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let message = `Request failed (${response.status})`;
  let details: string[] | undefined;
  try {
    const payload = (await response.json()) as {
      error?: string;
      message?: string;
      details?: unknown;
    };
    if (typeof payload.error === "string" && payload.error.length > 0) {
      message = payload.error;
    } else if (typeof payload.message === "string" && payload.message.length > 0) {
      message = payload.message;
    }
    if (Array.isArray(payload.details)) {
      details = payload.details.filter((item): item is string => typeof item === "string");
    }
  } catch {
    // Fall back to HTTP status message when response body is not JSON.
  }
  return new ApiError(message, response.status, details);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers
    }
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as T;
}

function normalizeNoteName(name: string): string {
  let cleaned = name.trim().replace(/^\/+/, "");
  if (cleaned.startsWith("notes/")) {
    cleaned = cleaned.slice("notes/".length);
  }
  return cleaned;
}

export function assetUrl(relPath: string, version?: number): string {
  let cleaned = relPath.trim().replace(/^\/+/, "");
  if (cleaned.startsWith("assets/")) {
    cleaned = cleaned.slice("assets/".length);
  }
  const encoded = cleaned
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const base = `./api/assets/${encoded}`;
  return version !== undefined && Number.isFinite(version) ? `${base}?v=${version}` : base;
}

export function exportDataPackUrl(): string {
  return "./api/datapack/export";
}

export async function importDataPack(
  file: File,
  mode: DataPackImportMode = "merge"
): Promise<ImportDataPackResponse> {
  const response = await fetch(`./api/datapack/import?mode=${encodeURIComponent(mode)}`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": file.type || "application/octet-stream",
      "x-filename": encodeURIComponent(file.name)
    },
    body: file
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as ImportDataPackResponse;
}

export async function uploadAsset(filename: string, file: File): Promise<UploadAssetResponse> {
  const trimmed = filename.trim();
  const response = await fetch(`./api/assets/${encodeURIComponent(trimmed)}`, {
    method: "PUT",
    headers: {
      Accept: "application/json",
      "Content-Type": file.type || "application/octet-stream"
    },
    body: file
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as UploadAssetResponse;
}

export function fetchBootstrap(): Promise<BootstrapPayload> {
  return requestJson<BootstrapPayload>("./api/bootstrap");
}

export function upsertEntity(
  collection: string,
  entity: Entity,
  options?: { create?: boolean }
): Promise<Entity> {
  const encodedCollection = encodeURIComponent(collection);
  if (options?.create) {
    return requestJson<Entity>(`./api/entities/${encodedCollection}`, {
      method: "POST",
      body: JSON.stringify(entity)
    });
  }
  return requestJson<Entity>(
    `./api/entities/${encodedCollection}/${encodeURIComponent(entity.id)}`,
    {
      method: "PUT",
      body: JSON.stringify(entity)
    }
  );
}

export function deleteEntity(collection: string, id: string): Promise<DeleteEntityResponse> {
  return requestJson<DeleteEntityResponse>(
    `./api/entities/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`,
    {
      method: "DELETE"
    }
  );
}

export function updateLayerAnchor(
  layerId: string,
  anchor: LayerAnchor
): Promise<LayerDefinition> {
  return requestJson<LayerDefinition>(`./api/layers/${encodeURIComponent(layerId)}`, {
    method: "PUT",
    body: JSON.stringify({ anchor })
  });
}

export function fetchNote(name: string): Promise<NoteResponse> {
  return requestJson<NoteResponse>(
    `./api/notes/${encodeURIComponent(normalizeNoteName(name))}`
  );
}

export function saveNote(name: string, content: string): Promise<NoteResponse> {
  return requestJson<NoteResponse>(
    `./api/notes/${encodeURIComponent(normalizeNoteName(name))}`,
    {
      method: "PUT",
      body: JSON.stringify({ content })
    }
  );
}

export function fetchHaStates(entityIds: string[]): Promise<HaStatesResponse> {
  const cleanedIds = entityIds.map((id) => id.trim()).filter((id) => id.length > 0);
  const query =
    cleanedIds.length > 0 ? `?ids=${encodeURIComponent(cleanedIds.join(","))}` : "";
  return requestJson<HaStatesResponse>(`./api/ha/states${query}`);
}

export function subscribeEvents(onEvent: (event: DataPackChangeEvent) => void): () => void {
  if (typeof EventSource === "undefined") {
    return () => {};
  }

  const source = new EventSource("./api/events");
  const handleChange = (event: MessageEvent<string>) => {
    try {
      const parsed = JSON.parse(event.data) as DataPackChangeEvent;
      onEvent(parsed);
    } catch {
      // Ignore malformed SSE payloads.
    }
  };

  source.addEventListener("change", handleChange as EventListener);
  return () => {
    source.close();
  };
}
