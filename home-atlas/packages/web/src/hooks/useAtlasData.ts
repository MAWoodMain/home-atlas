import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BootstrapPayload,
  Entity,
  LayerAnchor,
  LayerDefinition
} from "@home-atlas/shared";
import {
  deleteEntity,
  fetchBootstrap,
  subscribeEvents,
  updateLayerAnchor,
  upsertEntity
} from "../api.js";

export interface UseAtlasDataOptions {
  isFormDirty?: boolean;
}

export interface UseAtlasDataResult {
  bootstrap: BootstrapPayload | null;
  loading: boolean;
  error: string | null;
  dataVersion: number;
  externalUpdatePending: boolean;
  dismissExternalUpdate: () => void;
  reload: () => Promise<BootstrapPayload | null>;
  saveEntity: (
    collection: string,
    entity: Entity,
    options?: { create?: boolean }
  ) => Promise<Entity>;
  removeEntity: (collection: string, id: string) => Promise<void>;
  saveLayerAnchor: (layerId: string, anchor: LayerAnchor) => Promise<LayerDefinition>;
}

export function useAtlasData(options: UseAtlasDataOptions = {}): UseAtlasDataResult {
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState<number>(0);
  const [externalUpdatePending, setExternalUpdatePending] = useState<boolean>(false);

  const isFormDirtyRef = useRef<boolean>(Boolean(options.isFormDirty));
  isFormDirtyRef.current = Boolean(options.isFormDirty);

  const mountedRef = useRef<boolean>(true);
  const requestSeqRef = useRef<number>(0);

  const loadBootstrap = useCallback(async (silent: boolean): Promise<BootstrapPayload | null> => {
    const seq = ++requestSeqRef.current;
    if (!silent) {
      setLoading(true);
    }
    try {
      const payload = await fetchBootstrap();
      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return null;
      }
      setBootstrap(payload);
      setError(null);
      setExternalUpdatePending(false);
      setDataVersion((v) => v + 1);
      return payload;
    } catch (err) {
      if (!mountedRef.current || seq !== requestSeqRef.current) {
        return null;
      }
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      return null;
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current && !silent) {
        setLoading(false);
      }
    }
  }, []);

  const reload = useCallback((): Promise<BootstrapPayload | null> => {
    return loadBootstrap(false);
  }, [loadBootstrap]);

  const dismissExternalUpdate = useCallback(() => {
    setExternalUpdatePending(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadBootstrap(false);

    const unsubscribe = subscribeEvents(() => {
      if (!mountedRef.current) return;
      if (isFormDirtyRef.current) {
        setExternalUpdatePending(true);
      } else {
        void loadBootstrap(true);
      }
    });

    return () => {
      mountedRef.current = false;
      unsubscribe();
    };
  }, [loadBootstrap]);

  const saveEntity = useCallback(
    async (
      collection: string,
      entity: Entity,
      upsertOptions?: { create?: boolean }
    ): Promise<Entity> => {
      const saved = await upsertEntity(collection, entity, upsertOptions);
      if (mountedRef.current) {
        setBootstrap((prev) => {
          if (!prev) return prev;
          const currentList = prev.entities[collection] ?? [];
          const idx = currentList.findIndex((item) => item.id === saved.id);
          const nextList =
            idx >= 0
              ? currentList.map((item, i) => (i === idx ? saved : item))
              : [...currentList, saved];
          return {
            ...prev,
            entities: {
              ...prev.entities,
              [collection]: nextList
            }
          };
        });
      }
      return saved;
    },
    []
  );

  const removeEntity = useCallback(async (collection: string, id: string): Promise<void> => {
    await deleteEntity(collection, id);
    if (mountedRef.current) {
      setBootstrap((prev) => {
        if (!prev) return prev;
        const currentList = prev.entities[collection] ?? [];
        return {
          ...prev,
          entities: {
            ...prev.entities,
            [collection]: currentList.filter((item) => item.id !== id)
          }
        };
      });
    }
  }, []);

  const saveLayerAnchor = useCallback(
    async (layerId: string, anchor: LayerAnchor): Promise<LayerDefinition> => {
      const updated = await updateLayerAnchor(layerId, anchor);
      if (mountedRef.current) {
        setBootstrap((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            layers: prev.layers.map((layer) => (layer.id === updated.id ? updated : layer))
          };
        });
      }
      return updated;
    },
    []
  );

  return {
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
  };
}
