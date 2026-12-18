'use client';

import { useEffect, useMemo, useState } from 'react';
import type { LibraryIndexEntry, ResolvedItemPath } from '@/lib/drive';
import type { CheckedItem, FavoriteItem } from '@/lib/userData';
import { formatDisplayDate } from '@/types/vitrine';
import {
  Calendar,
  CheckCircle2,
  Eye,
  FolderOpen,
  History,
  MapPin,
  MessageSquare,
  Trash2,
} from 'lucide-react';

interface HistoryViewProps {
  checkedMap: Record<string, CheckedItem>;
  favoritesById: Map<string, FavoriteItem>;
  customCovers: Record<string, string>;
  indexById: Map<string, LibraryIndexEntry>;
  resolveItemPath: (itemId: string) => Promise<ResolvedItemPath | null>;
  search: string;
  locatingId: string | null;
  onOpenCheckedItem: (item: CheckedItem) => void;
  onLocateCheckedItem: (item: CheckedItem) => void;
  onRemoveCheck: (id: string) => void;
}

export default function HistoryView({
  checkedMap,
  favoritesById,
  customCovers,
  indexById,
  resolveItemPath,
  search,
  locatingId,
  onOpenCheckedItem,
  onLocateCheckedItem,
  onRemoveCheck,
}: HistoryViewProps) {
  const [resolvedMap, setResolvedMap] = useState<
    Record<string, ResolvedItemPath | null>
  >({});

  // Résout automatiquement le chemin réel des éléments cochés absents de l'index (ex: sous-dossiers internes)
  useEffect(() => {
    let active = true;
    const missing = Object.values(checkedMap).filter(
      (item) => !indexById.get(item.id) && !(item.id in resolvedMap)
    );
    if (missing.length === 0) return;

    Promise.all(
      missing.map(async (item) => {
        const res = await resolveItemPath(item.id);
        return [item.id, res] as const;
      })
    ).then((results) => {
      if (!active) return;
      const updates: Record<string, ResolvedItemPath | null> = {};
      for (const [id, res] of results) {
        updates[id] = res;
      }
      if (Object.keys(updates).length > 0) {
        setResolvedMap((prev) => ({ ...prev, ...updates }));
      }
    });

    return () => {
      active = false;
    };
  }, [checkedMap, indexById, resolveItemPath, resolvedMap]);

  const sortedItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const items = Object.values(checkedMap);

    const enriched = items.map((item) => {
      const resolved = resolvedMap[item.id];
      let indexedEntry = indexById.get(item.id);
      if (!indexedEntry && resolved?.parentModel) {
        indexedEntry = indexById.get(resolved.parentModel.id);
      }
      if (!indexedEntry && Array.isArray(item.ancestorIds)) {
        for (let i = item.ancestorIds.length - 1; i >= 0; i--) {
          const candidate = indexById.get(item.ancestorIds[i]);
          if (candidate && !candidate.isCategory) {
            indexedEntry = candidate;
            break;
          }
        }
      }

      const fav = favoritesById.get(item.id);
      const coverImageId =
        customCovers[item.id] ||
        (resolved?.parentModel ? customCovers[resolved.parentModel.id] : undefined) ||
        (indexedEntry ? customCovers[indexedEntry.id] : undefined) ||
        fav?.coverImageId ||
        resolved?.parentModel?.coverImageId ||
        indexedEntry?.coverImageId;

      let pathText = '';
      if (resolved && resolved.pathLabels.length > 0) {
        pathText = resolved.pathLabels.join(' › ');
      } else if (indexedEntry) {
        const parts = [...indexedEntry.pathLabels];
        if (indexedEntry.id !== item.id) {
          parts.push(indexedEntry.displayName);
        }
        pathText = parts.join(' › ');
      }

      return { item, coverImageId, pathText };
    });

    const filtered = q
      ? enriched.filter(
          ({ item, pathText }) =>
            item.name.toLowerCase().includes(q) ||
            (item.comment || '').toLowerCase().includes(q) ||
            pathText.toLowerCase().includes(q) ||
            item.date.includes(q)
        )
      : enriched;

    return filtered.sort((a, b) => b.item.date.localeCompare(a.item.date));
  }, [checkedMap, customCovers, favoritesById, indexById, resolvedMap, search]);

  const currentMonthPrefix = new Date().toISOString().slice(0, 7);
  const thisMonthCount = useMemo(
    () =>
      Object.values(checkedMap).filter((c) =>
        c.date.startsWith(currentMonthPrefix)
      ).length,
    [checkedMap, currentMonthPrefix]
  );

  if (sortedItems.length === 0) {
    return (
      <div className="text-center py-20 text-zinc-500 space-y-2">
        <History className="w-10 h-10 mx-auto text-zinc-700" />
        <p className="text-sm">
          {search.trim()
            ? 'Aucune impression ne correspond à ce filtre.'
            : 'Aucune pièce marquée comme imprimée pour le moment.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-zinc-900/70 border border-zinc-800 rounded-2xl px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
            <History className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-zinc-100">
              Historique des impressions ({sortedItems.length})
            </h2>
            <p className="text-xs text-zinc-400">
              {thisMonthCount} élément(s) imprimé(s) ce mois-ci — clique sur{' '}
              <strong>Localiser</strong> pour retrouver un modèle dans toute la
              collection.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4">
        {sortedItems.map(({ item, coverImageId, pathText }) => {
          const isLocating = locatingId === item.id;
          return (
            <div
              key={item.id}
              onClick={() => onOpenCheckedItem(item)}
              className="group cursor-pointer bg-zinc-900 border border-zinc-800 hover:border-emerald-500/60 rounded-2xl p-3.5 flex gap-3.5 transition"
            >
              <div className="w-24 h-24 rounded-xl bg-zinc-950 border border-zinc-800 overflow-hidden flex items-center justify-center shrink-0">
                {coverImageId ? (
                  <img
                    src={`/api/file/${coverImageId}?thumb=1`}
                    alt={item.name}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-contain group-hover:scale-105 transition duration-300"
                  />
                ) : (
                  <CheckCircle2 className="w-8 h-8 text-emerald-500/60" />
                )}
              </div>

              <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold text-sm text-zinc-100 group-hover:text-emerald-300 truncate transition">
                      {item.name}
                    </h3>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-medium shrink-0">
                      <Calendar className="w-3 h-3" />
                      {formatDisplayDate(item.date)}
                    </span>
                  </div>

                  {pathText && (
                    <p
                      title={pathText}
                      className="text-[11px] text-sky-400/90 flex items-center gap-1 truncate"
                    >
                      <FolderOpen className="w-3 h-3 shrink-0" />
                      <span className="truncate">{pathText}</span>
                    </p>
                  )}

                  {item.comment && (
                    <p className="text-xs text-emerald-200/90 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-2 py-1 flex items-start gap-1.5 line-clamp-2">
                      <MessageSquare className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{item.comment}</span>
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-end gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenCheckedItem(item);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-emerald-500 hover:text-zinc-950 text-zinc-200 text-xs font-medium transition"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Ouvrir
                  </button>

                  <button
                    type="button"
                    disabled={isLocating}
                    onClick={(e) => {
                      e.stopPropagation();
                      onLocateCheckedItem(item);
                    }}
                    title="Retrouver cet élément dans l'arborescence de la vitrine"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500 hover:text-zinc-950 text-sky-300 border border-sky-500/30 text-xs font-medium transition disabled:opacity-50"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    {isLocating ? 'Localisation...' : 'Localiser'}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveCheck(item.id);
                    }}
                    title="Retirer de l'historique (décocher)"
                    className="p-1.5 rounded-lg bg-zinc-800 hover:bg-red-500/25 text-zinc-400 hover:text-red-300 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
