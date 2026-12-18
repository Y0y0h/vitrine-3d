'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import type { LibraryIndexEntry, ResolvedItemPath } from '@/lib/drive';
import type { FavoriteItem, UserMetadata } from '@/lib/userData';
import { getTodayISO } from '@/types/vitrine';

export function useUserMetadata(
  initialUserData: UserMetadata,
  indexById?: Map<string, LibraryIndexEntry>,
  resolveItemPath?: (itemId: string) => Promise<ResolvedItemPath | null>
) {
  const [userData, setUserData] = useState<UserMetadata>(initialUserData);
  const userDataRef = useRef<UserMetadata>(initialUserData);
  userDataRef.current = userData;

  // Index O(1) des favoris par ID
  const favoritesById = useMemo(() => {
    const map = new Map<string, FavoriteItem>();
    for (const fav of userData.favorites) {
      map.set(fav.id, fav);
    }
    return map;
  }, [userData.favorites]);

  // Index O(1) du nombre d'éléments cochés par dossier (enrichi automatiquement via l'index global
  // pour que les checks faits depuis Favoris/Historique allument la pastille verte partout !)
  const checkedCountByFolderId = useMemo(() => {
    const counts = new Map<string, number>();
    const allChecked = Object.values(userData.checked);

    for (const item of allChecked) {
      const seen = new Set<string>();
      seen.add(item.id);
      if (Array.isArray(item.ancestorIds)) {
        for (const anc of item.ancestorIds) {
          seen.add(anc);
        }
      }

      // Propagation automatique via l'index global (couvre aussi les anciens checks faits depuis Favoris)
      if (indexById && indexById.size > 0) {
        const snapshot = Array.from(seen);
        for (const id of snapshot) {
          const indexed = indexById.get(id);
          if (indexed) {
            for (const pid of indexed.pathIds) {
              seen.add(pid);
            }
          }
        }
      }

      for (const id of seen) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }

    if (userData.favorites.length > 0 && allChecked.length > 0) {
      const favIds = new Set(userData.favorites.map((f) => f.id));
      let favCheckedCount = 0;
      for (const item of allChecked) {
        if (
          favIds.has(item.id) ||
          (Array.isArray(item.ancestorIds) &&
            item.ancestorIds.some((anc) => favIds.has(anc)))
        ) {
          favCheckedCount += 1;
        }
      }
      counts.set('favorites', favCheckedCount);
    }

    return counts;
  }, [indexById, userData.checked, userData.favorites]);

  const checkedCountTotal = useMemo(
    () => Object.keys(userData.checked).length,
    [userData.checked]
  );

  const getCheckedCountForFolder = useCallback(
    (folderId: string): number => checkedCountByFolderId.get(folderId) ?? 0,
    [checkedCountByFolderId]
  );

  const saveFavorite = useCallback(
    async (
      baseItem: Omit<FavoriteItem, 'addedAt' | 'comment'>,
      comment?: string
    ) => {
      const previousData = userDataRef.current;
      const existing = previousData.favorites.find((f) => f.id === baseItem.id);
      const cleanedComment = comment?.trim() || undefined;

      const itemToSave: FavoriteItem = {
        ...baseItem,
        addedAt: existing?.addedAt || getTodayISO(),
        comment: cleanedComment,
      };

      const optimisticFavorites = existing
        ? previousData.favorites.map((f) =>
            f.id === baseItem.id ? itemToSave : f
          )
        : [itemToSave, ...previousData.favorites];

      setUserData({
        ...previousData,
        favorites: optimisticFavorites,
      });

      try {
        const res = await fetch('/api/userdata', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'setFavorite', item: itemToSave }),
        });
        if (res.ok) {
          const updated: UserMetadata = await res.json();
          setUserData(updated);
        } else {
          setUserData(previousData);
          const errText = await res.text();
          alert(errText);
        }
      } catch {
        setUserData(previousData);
      }
    },
    []
  );

  const removeFavorite = useCallback(async (targetId: string) => {
    const previousData = userDataRef.current;

    setUserData({
      ...previousData,
      favorites: previousData.favorites.filter((f) => f.id !== targetId),
    });

    try {
      const res = await fetch('/api/userdata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'removeFavorite', id: targetId }),
      });
      if (res.ok) {
        const updated: UserMetadata = await res.json();
        setUserData(updated);
      } else {
        setUserData(previousData);
      }
    } catch {
      setUserData(previousData);
    }
  }, []);

  const saveCheckDate = useCallback(
    async (params: {
      id: string;
      name: string;
      date: string;
      ancestorIds: string[];
      comment?: string;
      modelId?: string;
    }) => {
      const previousData = userDataRef.current;
      const chosenDate = params.date || getTodayISO();
      const cleanedComment = params.comment?.trim() || undefined;

      // Enrichir avec les vrais ancêtres depuis l'index ou Drive (indispensable quand on coche depuis Favoris/Historique)
      const enrichedAncestors = new Set<string>(
        params.ancestorIds.filter(
          (id) => id && id !== 'root' && id !== 'favorites' && id !== 'history'
        )
      );
      enrichedAncestors.add(params.id);

      const lookupId = params.modelId || params.id;
      const indexed = indexById?.get(lookupId);
      if (indexed) {
        for (const pid of indexed.pathIds) {
          enrichedAncestors.add(pid);
        }
      } else if (resolveItemPath) {
        const resolved = await resolveItemPath(lookupId);
        if (resolved) {
          for (const pid of resolved.pathIds) {
            enrichedAncestors.add(pid);
          }
          if (resolved.parentModel) {
            enrichedAncestors.add(resolved.parentModel.id);
          }
        }
      }

      const finalAncestorIds = Array.from(enrichedAncestors);

      setUserData({
        ...previousData,
        checked: {
          ...previousData.checked,
          [params.id]: {
            id: params.id,
            name: params.name,
            date: chosenDate,
            ancestorIds: finalAncestorIds,
            comment: cleanedComment,
          },
        },
      });

      try {
        const res = await fetch('/api/userdata', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'setCheck',
            id: params.id,
            name: params.name,
            date: chosenDate,
            ancestorIds: finalAncestorIds,
            comment: cleanedComment,
          }),
        });
        if (res.ok) {
          const updated: UserMetadata = await res.json();
          setUserData(updated);
        } else {
          setUserData(previousData);
        }
      } catch {
        setUserData(previousData);
      }
    },
    [indexById, resolveItemPath]
  );

  const removeCheck = useCallback(async (nodeId: string) => {
    const previousData = userDataRef.current;
    const nextChecked = { ...previousData.checked };
    delete nextChecked[nodeId];
    setUserData({
      ...previousData,
      checked: nextChecked,
    });

    try {
      const res = await fetch('/api/userdata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'removeCheck', id: nodeId }),
      });
      if (res.ok) {
        const updated: UserMetadata = await res.json();
        setUserData(updated);
      } else {
        setUserData(previousData);
      }
    } catch {
      setUserData(previousData);
    }
  }, []);

  const customCovers = useMemo(
    () => userData.customCovers || {},
    [userData.customCovers]
  );

  const setCustomCover = useCallback(
    async (folderId: string, imageId: string) => {
      if (!folderId || !imageId) return;
      const previousData = userDataRef.current;

      setUserData({
        ...previousData,
        customCovers: {
          ...(previousData.customCovers || {}),
          [folderId]: imageId,
        },
      });

      try {
        const res = await fetch('/api/userdata', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'setCover', folderId, imageId }),
        });
        if (res.ok) {
          const updated: UserMetadata = await res.json();
          setUserData(updated);
        } else {
          setUserData(previousData);
        }
      } catch {
        setUserData(previousData);
      }
    },
    []
  );

  const removeCustomCover = useCallback(async (folderId: string) => {
    if (!folderId) return;
    const previousData = userDataRef.current;
    const nextCovers = { ...(previousData.customCovers || {}) };
    delete nextCovers[folderId];

    setUserData({
      ...previousData,
      customCovers: nextCovers,
    });

    try {
      const res = await fetch('/api/userdata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'removeCover', folderId }),
      });
      if (res.ok) {
        const updated: UserMetadata = await res.json();
        setUserData(updated);
      } else {
        setUserData(previousData);
      }
    } catch {
      setUserData(previousData);
    }
  }, []);

  const refreshUserData = useCallback(async () => {
    try {
      const res = await fetch('/api/userdata');
      if (res.ok) {
        const fresh: UserMetadata = await res.json();
        setUserData(fresh);
      }
    } catch {
      // ignorer
    }
  }, []);

  return {
    userData,
    favoritesById,
    customCovers,
    checkedCountByFolderId,
    checkedCountTotal,
    getCheckedCountForFolder,
    saveFavorite,
    removeFavorite,
    saveCheckDate,
    removeCheck,
    setCustomCover,
    removeCustomCover,
    refreshUserData,
  };
}
