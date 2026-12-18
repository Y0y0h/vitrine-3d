'use client';

import { memo } from 'react';
import type { BrowseEntry } from '@/lib/drive';
import type { WarmCacheStatus } from '@/lib/cacheManager';
import type { BreadcrumbItem, SearchScope, UpdateStatus } from '@/types/vitrine';
import {
  Search,
  Layers,
  FolderOpen,
  ChevronRight,
  RefreshCw,
  Loader2,
  Home,
  Star,
  Settings,
  ArrowDownCircle,
  Check,
  X,
  Globe,
  History,
  Database,
  ZoomIn,
  ZoomOut,
  PanelRight,
} from 'lucide-react';

interface HeaderBarProps {
  appVersion: string;
  isElectron: boolean;
  updateStatus: UpdateStatus;
  availableVersion: string;
  downloadPercent: number;
  onCheckUpdates: () => void;
  onDownloadUpdate: () => void;
  onInstallUpdate: () => void;
  search: string;
  searchScope: SearchScope;
  indexedCount: number;
  warmStatus: WarmCacheStatus | null;
  onSearchChange: (value: string) => void;
  onSearchScopeChange: (scope: SearchScope) => void;
  onOpenCacheSettings: () => void;
  gridColumns: number;
  minGridColumns: number;
  maxGridColumns: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  editMode: boolean;
  onToggleEditMode: () => void;
  refreshing: boolean;
  onRefreshDrive: () => void;
  onOpenSettings: () => void;
  favoritesCount: number;
  checkedCountTotal: number;
  topCategories: BrowseEntry[];
  activeRootId: string;
  breadcrumbs: BreadcrumbItem[];
  getCheckedCountForFolder: (folderId: string) => number;
  onNavigateToFolder: (
    targetId: string,
    targetLabel: string,
    existingIndex?: number
  ) => void;
  onPrefetchFolder: (folderId: string) => void;
  onCancelPrefetchFolder: (folderId: string) => void;
}

const HeaderBar = memo(function HeaderBar({
  appVersion,
  isElectron,
  updateStatus,
  availableVersion,
  downloadPercent,
  onCheckUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  search,
  searchScope,
  indexedCount,
  warmStatus,
  onSearchChange,
  onSearchScopeChange,
  onOpenCacheSettings,
  gridColumns,
  minGridColumns,
  maxGridColumns,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  editMode,
  onToggleEditMode,
  refreshing,
  onRefreshDrive,
  onOpenSettings,
  favoritesCount,
  checkedCountTotal,
  topCategories,
  activeRootId,
  breadcrumbs,
  getCheckedCountForFolder,
  onNavigateToFolder,
  onPrefetchFolder,
  onCancelPrefetchFolder,
}: HeaderBarProps) {
  return (
    <header className="sticky top-0 z-10 bg-zinc-950/85 backdrop-blur border-b border-zinc-800">
      <div className="w-full px-4 sm:px-8 py-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div
            onClick={() => onNavigateToFolder('root', 'Accueil')}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <Layers className="w-6 h-6 text-sky-400" />
            <h1 className="text-xl font-bold tracking-tight">
              Ma Vitrine STL &amp; Images
            </h1>
            {appVersion && (
              <span className="text-[11px] font-mono text-zinc-500 bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded-full">
                v{appVersion}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap sm:flex-nowrap">
            {/* Barre de recherche avec bascule Dossier / Globale */}
            <div className="flex items-center flex-1 sm:w-96 bg-zinc-900 border border-zinc-800 focus-within:border-sky-500 rounded-xl overflow-hidden">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={
                    searchScope === 'global'
                      ? indexedCount > 0
                        ? `Recherche globale (${indexedCount} éléments)...`
                        : 'Recherche globale (indexer pour tout couvrir)...'
                      : 'Filtrer ce dossier...'
                  }
                  className="w-full pl-9 pr-7 py-2 bg-transparent text-sm focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    title="Effacer le filtre"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center border-l border-zinc-800 p-1 gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onSearchScopeChange('folder')}
                  title="Filtrer uniquement le dossier ouvert"
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium transition ${
                    searchScope === 'folder'
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  Dossier
                </button>
                <button
                  type="button"
                  onClick={() => onSearchScopeChange('global')}
                  title="Rechercher dans toute la bibliothèque"
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition ${
                    searchScope === 'global'
                      ? 'bg-sky-500 text-zinc-950 font-semibold'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <Globe className="w-3 h-3" />
                  Global
                </button>
              </div>
            </div>

            {/* Indicateur discret quand une indexation/pré-cache tourne en fond */}
            {warmStatus?.running && (
              <button
                type="button"
                onClick={onOpenCacheSettings}
                title="Voir la progression de l'indexation / pré-cache SSD"
                className="flex items-center gap-1.5 px-2.5 py-2 bg-sky-500/15 border border-sky-500/40 text-sky-300 rounded-xl text-xs font-medium shrink-0"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span className="hidden xl:inline">
                  {warmStatus.phase === 'thumbs'
                    ? `Miniatures ${warmStatus.cachedThumbs}/${warmStatus.totalThumbs}`
                    : `Index ${warmStatus.indexedEntries}…`}
                </span>
              </button>
            )}

            {/* Bouton Mise à jour GitHub (Electron) */}
            {isElectron && (
              <>
                {updateStatus === 'available' && (
                  <button
                    onClick={onDownloadUpdate}
                    className="flex items-center gap-1.5 px-3 py-2 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold rounded-xl text-xs transition shrink-0 animate-pulse"
                  >
                    <ArrowDownCircle className="w-4 h-4" />
                    Update v{availableVersion} dispo !
                  </button>
                )}
                {updateStatus === 'downloading' && (
                  <span className="flex items-center gap-1.5 px-3 py-2 bg-sky-500/20 border border-sky-500/40 text-sky-300 rounded-xl text-xs font-medium shrink-0">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    MàJ {downloadPercent}%
                  </span>
                )}
                {updateStatus === 'downloaded' && (
                  <button
                    onClick={onInstallUpdate}
                    className="flex items-center gap-1.5 px-3 py-2 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold rounded-xl text-xs transition shrink-0"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Installer v{availableVersion}
                  </button>
                )}
                {(updateStatus === 'idle' ||
                  updateStatus === 'checking' ||
                  updateStatus === 'up-to-date') && (
                  <button
                    onClick={onCheckUpdates}
                    disabled={updateStatus === 'checking'}
                    title="Vérifier les mises à jour sur GitHub"
                    className="flex items-center gap-1.5 px-3 py-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs text-zinc-300 transition shrink-0"
                  >
                    {updateStatus === 'checking' ? (
                      <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                    ) : updateStatus === 'up-to-date' ? (
                      <Check className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <ArrowDownCircle className="w-4 h-4 text-zinc-400" />
                    )}
                    <span className="hidden lg:inline">
                      {updateStatus === 'up-to-date' ? 'À jour' : 'MàJ'}
                    </span>
                  </button>
                )}
              </>
            )}

            {/* Contrôle de zoom de la grille (- / N col / +) */}
            <div
              title="Zoom de la vitrine (ou Ctrl + Molette sur la grille)"
              className="flex items-center bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden shrink-0"
            >
              <button
                type="button"
                onClick={onZoomOut}
                disabled={gridColumns >= maxGridColumns}
                title="Dézoomer (afficher plus d'éléments par ligne)"
                className="p-2 hover:bg-zinc-800 text-zinc-300 transition disabled:opacity-35"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onResetZoom}
                title="Réinitialiser le zoom par défaut (6 colonnes)"
                className="px-1.5 py-2 text-[11px] font-mono text-zinc-400 hover:text-zinc-100 transition min-w-[42px] text-center"
              >
                {gridColumns} col
              </button>
              <button
                type="button"
                onClick={onZoomIn}
                disabled={gridColumns <= minGridColumns}
                title="Zoomer (agrandir les cartes)"
                className="p-2 hover:bg-zinc-800 text-zinc-300 transition disabled:opacity-35"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>

            {/* Bouton Mode Édition (split-screen arborescence Google Drive à droite) */}
            <button
              type="button"
              onClick={onToggleEditMode}
              title="Ouvrir / fermer l'éditeur d'arborescence Google Drive sur la droite"
              className={`flex items-center gap-1.5 px-3 py-2 border rounded-xl text-xs font-medium transition shrink-0 ${
                editMode
                  ? 'bg-amber-400 text-zinc-950 border-amber-300 font-semibold'
                  : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300'
              }`}
            >
              <PanelRight className="w-4 h-4" />
              <span className="hidden md:inline">Éditer</span>
            </button>

            <button
              onClick={onRefreshDrive}
              disabled={refreshing}
              title="Resynchroniser les dossiers Google Drive"
              className="flex items-center gap-1.5 px-3 py-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs text-zinc-300 transition shrink-0"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? 'animate-spin text-sky-400' : ''}`}
              />
              <span className="hidden md:inline">Actualiser</span>
            </button>

            <button
              onClick={onOpenCacheSettings}
              title="Cache local SSD & Indexation globale"
              className="p-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-zinc-300 transition shrink-0"
            >
              <Database className="w-4 h-4 text-sky-400" />
            </button>

            <button
              onClick={onOpenSettings}
              title="Paramètres Google Drive & Export/Import multi-PC"
              className="p-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-zinc-300 transition shrink-0"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Menu rapide : Accueil + Favoris + Imprimés + Rubriques niveau 1 */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            onClick={() => onNavigateToFolder('root', 'Accueil')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition shrink-0 ${
              activeRootId === 'root'
                ? 'bg-sky-500 text-zinc-950 font-semibold'
                : 'bg-zinc-900 text-zinc-300 border border-zinc-800 hover:border-zinc-700'
            }`}
          >
            <Home className="w-3.5 h-3.5" />
            Accueil
          </button>

          <button
            onClick={() => onNavigateToFolder('favorites', 'Favoris')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition shrink-0 ${
              activeRootId === 'favorites'
                ? 'bg-amber-400 text-zinc-950 font-semibold'
                : 'bg-zinc-900 text-amber-300 border border-amber-500/30 hover:border-amber-400/60'
            }`}
          >
            <Star className="w-3.5 h-3.5 fill-current" />
            Favoris ({favoritesCount})
          </button>

          <button
            onClick={() => onNavigateToFolder('history', 'Historique')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition shrink-0 ${
              activeRootId === 'history'
                ? 'bg-emerald-500 text-zinc-950 font-semibold'
                : 'bg-zinc-900 text-emerald-300 border border-emerald-500/30 hover:border-emerald-400/60'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Imprimés ({checkedCountTotal})
          </button>

          {topCategories.map((cat) => {
            const catCheckedCount = getCheckedCountForFolder(cat.id);
            return (
              <button
                key={cat.id}
                onClick={() => onNavigateToFolder(cat.id, cat.displayName, 0)}
                onMouseEnter={() => onPrefetchFolder(cat.id)}
                onMouseLeave={() => onCancelPrefetchFolder(cat.id)}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition shrink-0 ${
                  activeRootId === cat.id
                    ? 'bg-sky-500 text-zinc-950 font-semibold'
                    : 'bg-zinc-900 text-zinc-300 border border-zinc-800 hover:border-zinc-700'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                {cat.displayName}
                {catCheckedCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-zinc-950 text-[10px] font-bold">
                    {catCheckedCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Fil d'Ariane */}
        {breadcrumbs.length > 1 && (
          <nav className="flex items-center gap-1.5 text-xs text-zinc-400 overflow-x-auto pt-1">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <div
                  key={`${crumb.id}-${idx}`}
                  className="flex items-center gap-1.5 shrink-0"
                >
                  {idx > 0 && (
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-600" />
                  )}
                  <button
                    onClick={() =>
                      !isLast && onNavigateToFolder(crumb.id, crumb.label, idx)
                    }
                    disabled={isLast}
                    className={`px-2 py-0.5 rounded-lg transition ${
                      isLast
                        ? 'text-sky-400 font-semibold bg-sky-500/10 cursor-default'
                        : 'hover:text-zinc-200 hover:bg-zinc-900'
                    }`}
                  >
                    {crumb.label}
                  </button>
                </div>
              );
            })}
          </nav>
        )}
      </div>
    </header>
  );
});

export default HeaderBar;
