'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { FolderBrowseResult, ModelDetails } from '@/lib/drive';

// Cache RAM côté client + préchargement au survol pour une navigation instantanée (0 ms sur cache chaud)
export function useClientCache() {
  const folderCacheRef = useRef(new Map<string, FolderBrowseResult>());
  const modelCacheRef = useRef(new Map<string, ModelDetails>());
  const inFlightFoldersRef = useRef(
    new Map<string, Promise<FolderBrowseResult | null>>()
  );
  const inFlightModelsRef = useRef(
    new Map<string, Promise<ModelDetails | null>>()
  );
  const preloadedImagesRef = useRef(new Set<string>());
  const hoverTimersRef = useRef(
    new Map<string, ReturnType<typeof setTimeout>>()
  );

  useEffect(() => {
    const timers = hoverTimersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const preloadImage = useCallback((imgId: string, thumb = false) => {
    if (!imgId || typeof window === 'undefined') return;
    const url = thumb ? `/api/file/${imgId}?thumb=1` : `/api/file/${imgId}`;
    if (preloadedImagesRef.current.has(url)) return;
    preloadedImagesRef.current.add(url);
    const img = new window.Image();
    img.decoding = 'async';
    img.src = url;
  }, []);

  const getCachedFolder = useCallback((folderId: string) => {
    return folderCacheRef.current.get(folderId) ?? null;
  }, []);

  const getCachedModel = useCallback((modelId: string) => {
    return modelCacheRef.current.get(modelId) ?? null;
  }, []);

  const fetchFolder = useCallback(
    async (
      folderId: string,
      forceRefresh = false
    ): Promise<FolderBrowseResult | null> => {
      if (!forceRefresh) {
        const cached = folderCacheRef.current.get(folderId);
        if (cached) return cached;

        const existing = inFlightFoldersRef.current.get(folderId);
        if (existing) return existing;
      }

      const promise = (async (): Promise<FolderBrowseResult | null> => {
        try {
          const res = await fetch(`/api/browse/${folderId}`);
          if (!res.ok) return null;
          const data: FolderBrowseResult = await res.json();
          folderCacheRef.current.set(folderId, data);
          return data;
        } catch {
          return null;
        }
      })();

      inFlightFoldersRef.current.set(folderId, promise);
      try {
        return await promise;
      } finally {
        inFlightFoldersRef.current.delete(folderId);
      }
    },
    []
  );

  const fetchModel = useCallback(
    async (
      modelId: string,
      forceRefresh = false
    ): Promise<ModelDetails | null> => {
      if (!forceRefresh) {
        const cached = modelCacheRef.current.get(modelId);
        if (cached) return cached;

        const existing = inFlightModelsRef.current.get(modelId);
        if (existing) return existing;
      }

      const promise = (async (): Promise<ModelDetails | null> => {
        try {
          const res = await fetch(`/api/model/${modelId}`);
          if (!res.ok) return null;
          const data: ModelDetails = await res.json();
          modelCacheRef.current.set(modelId, data);
          // Précharger discrètement la 1re image grand format du modèle
          if (data.images[0]?.id) {
            preloadImage(data.images[0].id, false);
          }
          return data;
        } catch {
          return null;
        }
      })();

      inFlightModelsRef.current.set(modelId, promise);
      try {
        return await promise;
      } finally {
        inFlightModelsRef.current.delete(modelId);
      }
    },
    [preloadImage]
  );

  const schedulePrefetchFolder = useCallback(
    (folderId: string) => {
      if (
        !folderId ||
        folderId === 'root' ||
        folderId === 'favorites' ||
        folderCacheRef.current.has(folderId) ||
        inFlightFoldersRef.current.has(folderId)
      ) {
        return;
      }
      const key = `folder:${folderId}`;
      if (hoverTimersRef.current.has(key)) return;

      const timer = setTimeout(() => {
        hoverTimersRef.current.delete(key);
        void fetchFolder(folderId);
      }, 90);
      hoverTimersRef.current.set(key, timer);
    },
    [fetchFolder]
  );

  const schedulePrefetchModel = useCallback(
    (modelId: string, coverImageId?: string) => {
      if (!modelId) return;
      if (coverImageId) {
        preloadImage(coverImageId, false);
      }
      if (
        modelCacheRef.current.has(modelId) ||
        inFlightModelsRef.current.has(modelId)
      ) {
        return;
      }
      const key = `model:${modelId}`;
      if (hoverTimersRef.current.has(key)) return;

      const timer = setTimeout(() => {
        hoverTimersRef.current.delete(key);
        void fetchModel(modelId);
      }, 110);
      hoverTimersRef.current.set(key, timer);
    },
    [fetchModel, preloadImage]
  );

  const cancelPrefetch = useCallback((kind: 'folder' | 'model', id: string) => {
    const key = `${kind}:${id}`;
    const timer = hoverTimersRef.current.get(key);
    if (timer) {
      clearTimeout(timer);
      hoverTimersRef.current.delete(key);
    }
  }, []);

  const clearCache = useCallback(() => {
    folderCacheRef.current.clear();
    modelCacheRef.current.clear();
    preloadedImagesRef.current.clear();
  }, []);

  return {
    getCachedFolder,
    getCachedModel,
    fetchFolder,
    fetchModel,
    schedulePrefetchFolder,
    schedulePrefetchModel,
    cancelPrefetch,
    preloadImage,
    clearCache,
  };
}
