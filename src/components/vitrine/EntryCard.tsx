'use client';

import { memo } from 'react';
import type { BrowseEntry } from '@/lib/drive';
import type { CheckedItem, FavoriteItem } from '@/lib/userData';
import { formatDisplayDate } from '@/types/vitrine';
import {
  Box,
  Folder,
  FolderOpen,
  Star,
  CheckCircle2,
  ChevronRight,
  MapPin,
  History,
} from 'lucide-react';

interface EntryCardProps {
  entry: BrowseEntry;
  isInFavoritesView: boolean;
  favoriteEntry?: FavoriteItem;
  checkedInfo?: CheckedItem;
  checkedCount: number;
  pathLabel?: string;
  highlighted?: boolean;
  compact?: boolean;
  onSelect: (entry: BrowseEntry) => void;
  onRemoveFavorite: (targetId: string) => void;
  onLocate?: (entry: BrowseEntry) => void;
  onPrefetchFolder: (folderId: string) => void;
  onPrefetchModel: (modelId: string, coverImageId?: string) => void;
  onCancelPrefetch: (kind: 'folder' | 'model', id: string) => void;
}

const EntryCard = memo(function EntryCard({
  entry,
  isInFavoritesView,
  favoriteEntry,
  checkedInfo,
  checkedCount,
  pathLabel,
  highlighted = false,
  compact = false,
  onSelect,
  onRemoveFavorite,
  onLocate,
  onPrefetchFolder,
  onPrefetchModel,
  onCancelPrefetch,
}: EntryCardProps) {
  const isFavFolder = entry.id === 'favorites';
  const isHistoryFolder = entry.id === 'history';
  const isSpecialFolder = isFavFolder || isHistoryFolder;
  const isFavoritedEntry = !!favoriteEntry;

  const handleMouseEnter = () => {
    if (isSpecialFolder) return;
    if (entry.isCategory) {
      onPrefetchFolder(entry.id);
    } else {
      onPrefetchModel(entry.id, entry.coverImageId);
    }
  };

  const handleMouseLeave = () => {
    if (isSpecialFolder) return;
    onCancelPrefetch(entry.isCategory ? 'folder' : 'model', entry.id);
  };

  return (
    <div
      id={`entry-card-${entry.id}`}
      onClick={() => onSelect(entry)}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`group cursor-pointer rounded-2xl overflow-hidden transition flex flex-col border ${
        highlighted
          ? 'ring-2 ring-sky-400 border-sky-400 bg-sky-950/25 shadow-lg shadow-sky-500/20'
          : isFavFolder
          ? 'bg-amber-950/20 border-amber-500/40 hover:border-amber-400'
          : isHistoryFolder
          ? 'bg-emerald-950/20 border-emerald-500/40 hover:border-emerald-400'
          : entry.isCategory
          ? 'bg-zinc-900/70 border-zinc-800 hover:border-amber-500/60'
          : 'bg-zinc-900 border-zinc-800 hover:border-sky-500/60'
      }`}
    >
      <div className="aspect-[4/3] bg-zinc-950 relative overflow-hidden flex items-center justify-center p-1.5">
        {entry.coverImageId ? (
          <img
            src={`/api/file/${entry.coverImageId}?thumb=1`}
            alt={entry.displayName}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-contain group-hover:scale-105 transition duration-300"
          />
        ) : isFavFolder ? (
          <Star className="w-12 h-12 text-amber-400 fill-amber-400/30" />
        ) : isHistoryFolder ? (
          <History className="w-12 h-12 text-emerald-400" />
        ) : entry.isCategory ? (
          <Folder className="w-12 h-12 text-amber-400/70" />
        ) : (
          <Box className="w-12 h-12 text-zinc-600" />
        )}

        {isFavFolder ? (
          <span className="absolute top-2.5 left-2.5 flex items-center gap-1 bg-amber-400 text-zinc-950 text-[11px] font-bold px-2.5 py-1 rounded-lg shadow">
            <Star className="w-3 h-3 fill-zinc-950" />
            Raccourcis Favoris
          </span>
        ) : isHistoryFolder ? (
          <span className="absolute top-2.5 left-2.5 flex items-center gap-1 bg-emerald-400 text-zinc-950 text-[11px] font-bold px-2.5 py-1 rounded-lg shadow">
            <History className="w-3 h-3" />
            Historique Imprimés
          </span>
        ) : entry.isCategory ? (
          <span className="absolute top-2.5 left-2.5 flex items-center gap-1 bg-amber-500/90 text-zinc-950 text-[11px] font-semibold px-2.5 py-1 rounded-lg shadow">
            <FolderOpen className="w-3 h-3" />
            Rubrique
          </span>
        ) : (
          <span className="absolute top-2.5 left-2.5 flex items-center gap-1 bg-sky-500/90 text-zinc-950 text-[11px] font-semibold px-2.5 py-1 rounded-lg shadow">
            <Box className="w-3 h-3" />
            Modèle 3D
          </span>
        )}

        {/* Actions en haut à droite : Localiser dans la vitrine + Favori */}
        {!isSpecialFolder && (
          <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
            {onLocate && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onLocate(entry);
                }}
                title="Localiser dans l'arborescence de la vitrine"
                className="p-2 rounded-xl bg-zinc-950/85 hover:bg-sky-500 hover:text-zinc-950 text-sky-400 border border-sky-400/40 shadow transition"
              >
                <MapPin className="w-4 h-4" />
              </button>
            )}

            {(isInFavoritesView || isFavoritedEntry) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveFavorite(entry.id);
                }}
                title="Retirer des favoris"
                className="p-2 rounded-xl bg-zinc-950/85 hover:bg-zinc-900 text-amber-400 border border-amber-400/40 shadow transition"
              >
                <Star className="w-4 h-4 fill-amber-400" />
              </button>
            )}
          </div>
        )}

        {checkedInfo && (
          <span className="absolute bottom-2.5 right-2.5 flex items-center gap-1 bg-emerald-500 text-zinc-950 text-[11px] font-bold px-2.5 py-1 rounded-lg shadow">
            <CheckCircle2 className="w-3 h-3" />
            {formatDisplayDate(checkedInfo.date)}
          </span>
        )}
      </div>

      <div className={compact ? 'p-2.5 flex flex-col gap-1.5' : 'p-4 flex flex-col gap-2'}>
        {pathLabel && (
          <p
            title={pathLabel}
            className="text-[11px] text-sky-400/90 truncate font-medium flex items-center gap-1"
          >
            <FolderOpen className="w-3 h-3 shrink-0" />
            <span className="truncate">{pathLabel}</span>
          </p>
        )}

        <div className="flex items-center justify-between gap-2">
          <h2
            className={`font-semibold truncate transition ${
              compact ? 'text-xs' : 'text-base'
            } ${
              isFavFolder
                ? 'text-amber-300 group-hover:text-amber-200'
                : isHistoryFolder
                ? 'text-emerald-300 group-hover:text-emerald-200'
                : entry.isCategory
                ? 'text-zinc-100 group-hover:text-amber-400'
                : 'text-zinc-100 group-hover:text-sky-400'
            }`}
          >
            {entry.displayName}
          </h2>
          {(entry.isCategory || isSpecialFolder) && (
            <ChevronRight className="w-4 h-4 text-zinc-500 group-hover:text-amber-400 shrink-0" />
          )}
        </div>

        {favoriteEntry?.comment && (
          <p className="text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1 line-clamp-2">
            ★ {favoriteEntry.comment}
          </p>
        )}

        {checkedInfo?.comment && (
          <p className="text-xs text-emerald-300/90 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-2.5 py-1 line-clamp-2">
            ✓ {checkedInfo.comment}
          </p>
        )}

        {checkedCount > 0 && (
          <div className="flex items-center gap-1.5">
            <span
              title={`${checkedCount} élément(s) réalisé(s)`}
              className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full bg-emerald-500 text-zinc-950 text-xs font-bold shadow-sm"
            >
              {checkedCount}
            </span>
          </div>
        )}
      </div>
    </div>
  );
});

export default EntryCard;
