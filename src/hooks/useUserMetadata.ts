'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import type { FavoriteItem, UserMetadata } from '@/lib/userData';
import { getTodayISO } from '@/types/vitrine';

export function useUserMetadata(initialUserData: UserMetadata) {
  const [userData, setUserData] = useState<UserMetadata>(initialUserData);
  const userDataRef = useRef<UserMetadata>(initialUserData);
  userDataRef.current = userData;

  // Index O(1) des favoris par ID (évite .find() sur chaque carte à chaque rendu)
  const favoritesById = useMemo(() => {
    const map = new Map<string, FavoriteItem>();
    for (const fav of userData.favorites) {
      map.set(fav.id, fav);
    }
    return map;
  }, [userData.favorites]);

  // Index O(1) du nombre d'éléments cochés par dossier (incluant la vue 'favorites')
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
  }, [userData.checked, userData.favorites]);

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
    }) => {
      const previousData = userDataRef.current;
      const chosenDate = params.date || getTodayISO();
      const cleanedComment = params.comment?.trim() || undefined;

      setUserData({
        ...previousData,
        checked: {
          ...previousData.checked,
          [params.id]: {
            id: params.id,
            name: params.name,
            date: chosenDate,
            ancestorIds: params.ancestorIds,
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
            ancestorIds: params.ancestorIds,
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
    []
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
    checkedCountByFolderId,
    getCheckedCountForFolder,
    saveFavorite,
    removeFavorite,
    saveCheckDate,
    removeCheck,
    refreshUserData,
  };
}
