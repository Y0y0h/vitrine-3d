'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  LibraryIndex,
  LibraryIndexEntry,
  ResolvedItemPath,
} from '@/lib/drive';
import type { WarmCacheStatus } from '@/lib/cacheManager';

export function useLibraryIndex(enabled: boolean) {
  const [libraryIndex, setLibraryIndex] = useState<LibraryIndex | null>(null);
  const [warmStatus, setWarmStatus] = useState<WarmCacheStatus | null>(null);
  const resolvedPathsRef = useRef(new Map<string, ResolvedItemPath>());

  const refreshIndex = useCallback(async () => {
    try {
      const res = await fetch('/api/index');
      if (!res.ok) return;
      const data = (await res.json()) as {
        index: LibraryIndex | null;
        warmStatus: WarmCacheStatus;
      };
      setLibraryIndex(data.index);
      setWarmStatus(data.warmStatus);
    } catch {
      // ignorer
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refreshIndex();
  }, [enabled, refreshIndex]);

  // Suivi temps réel de l'indexation / pré-cache lorsqu'une tâche tourne
  useEffect(() => {
    if (!warmStatus?.running) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/cache/warm');
        if (!res.ok) return;
        const next: WarmCacheStatus = await res.json();
        setWarmStatus(next);
        if (!next.running) {
          void refreshIndex();
        }
      } catch {
        // ignorer
      }
    }, 900);

    return () => clearInterval(timer);
  }, [warmStatus?.running, refreshIndex]);

  const indexById = useMemo(() => {
    const map = new Map<string, LibraryIndexEntry>();
    if (libraryIndex) {
      for (const entry of libraryIndex.entries) {
        map.set(entry.id, entry);
      }
    }
    return map;
  }, [libraryIndex]);

  const startIndexing = useCallback(
    async (options?: { includeThumbs?: boolean; forceRescan?: boolean }) => {
      try {
        const res = await fetch('/api/cache/warm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'start',
            includeThumbs: Boolean(options?.includeThumbs),
            forceRescan: Boolean(options?.forceRescan),
          }),
        });
        if (res.ok) {
          const next: WarmCacheStatus = await res.json();
          setWarmStatus(next);
        }
      } catch {
        // ignorer
      }
    },
    []
  );

  const cancelIndexing = useCallback(async () => {
    try {
      const res = await fetch('/api/cache/warm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' }),
      });
      if (res.ok) {
        const next: WarmCacheStatus = await res.json();
        setWarmStatus(next);
      }
    } catch {
      // ignorer
    }
  }, []);

  // Résout le chemin complet d'un dossier, modèle ou sous-dossier (RAM -> Index global -> API Drive)
  const resolveItemPath = useCallback(
    async (itemId: string): Promise<ResolvedItemPath | null> => {
      if (!itemId || itemId === 'root' || itemId === 'favorites' || itemId === 'history') {
        return null;
      }

      const indexed = indexById.get(itemId);
      if (indexed) {
        return {
          id: indexed.id,
          name: indexed.displayName,
          isCategory: indexed.isCategory,
          pathIds: indexed.pathIds,
          pathLabels: indexed.pathLabels,
          browseFolderId: indexed.parentId || 'root',
          browseBreadcrumbs: [
            { id: 'root', label: 'Accueil' },
            ...indexed.pathIds.map((id, i) => ({
              id,
              label: indexed.pathLabels[i] || id,
            })),
          ],
        };
      }

      const cached = resolvedPathsRef.current.get(itemId);
      if (cached) return cached;

      try {
        const res = await fetch(`/api/resolve-path/${itemId}`);
        if (!res.ok) return null;
        const resolved: ResolvedItemPath = await res.json();
        resolvedPathsRef.current.set(itemId, resolved);
        return resolved;
      } catch {
        return null;
      }
    },
    [indexById]
  );

  const getPathLabel = useCallback(
    (itemId: string): string | undefined => {
      const indexed = indexById.get(itemId);
      if (indexed && indexed.pathLabels.length > 0) {
        return indexed.pathLabels.join(' › ');
      }
      const cached = resolvedPathsRef.current.get(itemId);
      if (cached && cached.pathLabels.length > 0) {
        return cached.pathLabels.join(' › ');
      }
      return undefined;
    },
    [indexById]
  );

  const clearResolvedPaths = useCallback(() => {
    resolvedPathsRef.current.clear();
  }, []);

  return {
    libraryIndex,
    indexById,
    warmStatus,
    refreshIndex,
    startIndexing,
    cancelIndexing,
    resolveItemPath,
    getPathLabel,
    clearResolvedPaths,
  };
}
