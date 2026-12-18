'use client';

import {
  useCallback,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { BrowseEntry, ModelDetails, ResolvedItemPath } from '@/lib/drive';
import type { CheckedItem, UserMetadata } from '@/lib/userData';
import {
  ITEMS_PER_PAGE,
  favoritesToBrowseEntries,
  type BreadcrumbItem,
  type SearchScope,
} from '@/types/vitrine';
import { useElectronUpdater } from '@/hooks/useElectronUpdater';
import { useClientCache } from '@/hooks/useClientCache';
import { useLibraryIndex } from '@/hooks/useLibraryIndex';
import { useUserMetadata } from '@/hooks/useUserMetadata';
import HeaderBar from './vitrine/HeaderBar';
import EntryCard from './vitrine/EntryCard';
import HistoryView from './vitrine/HistoryView';
import ModelDetailModal from './vitrine/ModelDetailModal';
import SettingsModal from './vitrine/SettingsModal';
import { Globe, Loader2, Database } from 'lucide-react';

interface VitrineClientProps {
  isConfigured: boolean;
  initialEntries: BrowseEntry[];
  initialUserData: UserMetadata;
}

export default function VitrineClient({
  isConfigured,
  initialEntries,
  initialUserData,
}: VitrineClientProps) {
  const [configured, setConfigured] = useState(isConfigured);
  const [showSettingsModal, setShowSettingsModal] = useState(!isConfigured);
  const [settingsTab, setSettingsTab] = useState<'drive' | 'cache'>('drive');

  const [rootEntries, setRootEntries] = useState<BrowseEntry[]>(initialEntries);
  const [currentEntries, setCurrentEntries] =
    useState<BrowseEntry[]>(initialEntries);
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([
    { id: 'root', label: 'Accueil' },
  ]);
  const [loadingFolder, setLoadingFolder] = useState(false);

  const [search, setSearch] = useState('');
  const [searchScope, setSearchScope] = useState<SearchScope>('folder');
  const deferredSearch = useDeferredValue(search);
  const [visibleCount, setVisibleCount] = useState<number>(ITEMS_PER_PAGE);
  const [refreshing, setRefreshing] = useState(false);

  // Surlignage temporaire après "Localiser dans la vitrine"
  const [highlightedEntryId, setHighlightedEntryId] = useState<string | null>(
    null
  );
  const [locatingId, setLocatingId] = useState<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Modèle sélectionné + chemin réel résolu dans l'arborescence
  const [selectedModel, setSelectedModel] = useState<BrowseEntry | null>(null);
  const [modelDetails, setModelDetails] = useState<ModelDetails | null>(null);
  const [selectedModelPath, setSelectedModelPath] =
    useState<ResolvedItemPath | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  // Compteurs anti-race-condition lors des clics rapides
  const navReqIdRef = useRef(0);
  const modelReqIdRef = useRef(0);

  const updater = useElectronUpdater();
  const cache = useClientCache();
  const library = useLibraryIndex(configured);
  const {
    userData,
    favoritesById,
    checkedCountByFolderId,
    checkedCountTotal,
    getCheckedCountForFolder,
    saveFavorite,
    removeFavorite,
    saveCheckDate,
    removeCheck,
    refreshUserData,
  } = useUserMetadata(
    initialUserData,
    library.indexById,
    library.resolveItemPath
  );

  const flashHighlight = useCallback((entryId: string) => {
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current);
    }
    setHighlightedEntryId(entryId);
    setTimeout(() => {
      document
        .getElementById(`entry-card-${entryId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedEntryId(null);
    }, 3000);
  }, []);

  const handleSearchChange = useCallback((value: string) => {
    setSearch(value);
    setVisibleCount(ITEMS_PER_PAGE);
  }, []);

  const handleSearchScopeChange = useCallback(
    (scope: SearchScope) => {
      setSearchScope(scope);
      setVisibleCount(ITEMS_PER_PAGE);
      // Si l'utilisateur passe en recherche globale sans index encore généré, lancer une indexation rapide
      if (
        scope === 'global' &&
        !library.libraryIndex &&
        !library.warmStatus?.running
      ) {
        void library.startIndexing({ includeThumbs: false });
      }
    },
    [library]
  );

  const navigateToFolder = useCallback(
    async (targetId: string, targetLabel: string, existingIndex?: number) => {
      const reqId = ++navReqIdRef.current;
      setSearch('');
      setVisibleCount(ITEMS_PER_PAGE);

      if (targetId === 'root') {
        setLoadingFolder(false);
        setBreadcrumbs([{ id: 'root', label: 'Accueil' }]);
        setCurrentEntries(rootEntries);
        return;
      }

      if (targetId === 'favorites') {
        setLoadingFolder(false);
        setBreadcrumbs([
          { id: 'root', label: 'Accueil' },
          { id: 'favorites', label: 'Favoris' },
        ]);
        setCurrentEntries(favoritesToBrowseEntries(userData.favorites));
        return;
      }

      if (targetId === 'history') {
        setLoadingFolder(false);
        setBreadcrumbs([
          { id: 'root', label: 'Accueil' },
          { id: 'history', label: 'Historique' },
        ]);
        return;
      }

      const updateBreadcrumbs = () => {
        if (typeof existingIndex === 'number') {
          setBreadcrumbs((prev) => prev.slice(0, existingIndex + 1));
        } else {
          setBreadcrumbs((prev) => [
            ...prev,
            { id: targetId, label: targetLabel },
          ]);
        }
      };

      const cached = cache.getCachedFolder(targetId);
      if (cached) {
        setLoadingFolder(false);
        setCurrentEntries(cached.entries);
        updateBreadcrumbs();
        return;
      }

      setLoadingFolder(true);
      try {
        const data = await cache.fetchFolder(targetId);
        if (reqId !== navReqIdRef.current) return;
        if (data) {
          setCurrentEntries(data.entries);
          updateBreadcrumbs();
        }
      } finally {
        if (reqId === navReqIdRef.current) {
          setLoadingFolder(false);
        }
      }
    },
    [cache, rootEntries, userData.favorites]
  );

  const jumpToResolvedBreadcrumbs = useCallback(
    async (targetId: string, targetBreadcrumbs: BreadcrumbItem[]) => {
      const reqId = ++navReqIdRef.current;
      setSelectedModel(null);
      setSearch('');
      setSearchScope('folder');
      setVisibleCount(ITEMS_PER_PAGE);

      if (targetId === 'root') {
        setLoadingFolder(false);
        setBreadcrumbs([{ id: 'root', label: 'Accueil' }]);
        setCurrentEntries(rootEntries);
        return;
      }

      const cached = cache.getCachedFolder(targetId);
      if (cached) {
        setLoadingFolder(false);
        setCurrentEntries(cached.entries);
        setBreadcrumbs(targetBreadcrumbs);
        return;
      }

      setLoadingFolder(true);
      try {
        const data = await cache.fetchFolder(targetId);
        if (reqId !== navReqIdRef.current) return;
        if (data) {
          setCurrentEntries(data.entries);
          setBreadcrumbs(targetBreadcrumbs);
        }
      } finally {
        if (reqId === navReqIdRef.current) {
          setLoadingFolder(false);
        }
      }
    },
    [cache, rootEntries]
  );

  // Retrouve et affiche n'importe quel élément (favori, historique, recherche) dans l'arborescence complète
  const locateItemInTree = useCallback(
    async (itemId: string) => {
      setLocatingId(itemId);
      try {
        const resolved = await library.resolveItemPath(itemId);
        if (!resolved) return;

        const targetFolderId = resolved.browseFolderId || 'root';
        const targetIdToHighlight = resolved.parentModel?.id || resolved.id;

        await jumpToResolvedBreadcrumbs(
          targetFolderId,
          resolved.browseBreadcrumbs
        );
        flashHighlight(targetIdToHighlight);
      } finally {
        setLocatingId(null);
      }
    },
    [flashHighlight, jumpToResolvedBreadcrumbs, library]
  );

  const openModelViewer = useCallback(
    async (entry: BrowseEntry) => {
      const reqId = ++modelReqIdRef.current;
      setSelectedModel(entry);
      setSelectedModelPath(null);

      // Résoudre en parallèle le vrai chemin complet (utile si ouvert depuis Favoris/Historique/Global)
      void library.resolveItemPath(entry.id).then((resolved) => {
        if (reqId === modelReqIdRef.current && resolved) {
          setSelectedModelPath(resolved);
        }
      });

      const cached = cache.getCachedModel(entry.id);
      if (cached) {
        setModelDetails(cached);
        setLoadingDetails(false);
        return;
      }

      setModelDetails(null);
      setLoadingDetails(true);
      try {
        const data = await cache.fetchModel(entry.id);
        if (reqId !== modelReqIdRef.current) return;
        if (data) {
          setModelDetails(data);
        }
      } finally {
        if (reqId === modelReqIdRef.current) {
          setLoadingDetails(false);
        }
      }
    },
    [cache, library]
  );

  // Ouvre directement un élément de l'historique (remonte au modèle parent si c'est un sous-dossier interne)
  const handleOpenCheckedItem = useCallback(
    async (item: CheckedItem) => {
      const resolved = await library.resolveItemPath(item.id);
      if (resolved?.parentModel) {
        await openModelViewer(resolved.parentModel);
        return;
      }
      const indexed = library.indexById.get(item.id);
      const fav = favoritesById.get(item.id);
      await openModelViewer({
        id: item.id,
        rawName: indexed?.rawName || item.name,
        displayName: indexed?.displayName || item.name,
        isCategory: false,
        coverImageId: fav?.coverImageId || indexed?.coverImageId,
      });
    },
    [favoritesById, library, openModelViewer]
  );

  const handleEntryClick = useCallback(
    (entry: BrowseEntry) => {
      if (entry.id === 'favorites') {
        void navigateToFolder('favorites', 'Favoris');
      } else if (entry.id === 'history') {
        void navigateToFolder('history', 'Historique');
      } else if (entry.isCategory) {
        // Si on clique sur une catégorie depuis la recherche globale, reconstruire son vrai fil d'Ariane
        const indexed = library.indexById.get(entry.id);
        if (searchScope === 'global' && deferredSearch.trim() && indexed) {
          const fullCrumbs: BreadcrumbItem[] = [
            { id: 'root', label: 'Accueil' },
            ...indexed.pathIds.map((id, i) => ({
              id,
              label: indexed.pathLabels[i] || id,
            })),
            { id: entry.id, label: entry.displayName },
          ];
          void jumpToResolvedBreadcrumbs(entry.id, fullCrumbs);
        } else {
          void navigateToFolder(entry.id, entry.displayName);
        }
      } else {
        void openModelViewer(entry);
      }
    },
    [
      deferredSearch,
      jumpToResolvedBreadcrumbs,
      library.indexById,
      navigateToFolder,
      openModelViewer,
      searchScope,
    ]
  );

  const handleRefreshDrive = useCallback(async () => {
    setRefreshing(true);
    try {
      await fetch('/api/model/refresh');
      cache.clearCache();
      library.clearResolvedPaths();

      const activeCrumb = breadcrumbs[breadcrumbs.length - 1];
      const [freshRoot] = await Promise.all([
        cache.fetchFolder('root', true),
        refreshUserData(),
        library.refreshIndex(),
      ]);

      if (freshRoot) {
        setRootEntries(freshRoot.entries);
        if (!activeCrumb || activeCrumb.id === 'root') {
          setCurrentEntries(freshRoot.entries);
        } else if (
          activeCrumb.id !== 'favorites' &&
          activeCrumb.id !== 'history'
        ) {
          const freshCurrent = await cache.fetchFolder(activeCrumb.id, true);
          if (freshCurrent) {
            setCurrentEntries(freshCurrent.entries);
          }
        }
      }
    } finally {
      setRefreshing(false);
    }
  }, [breadcrumbs, cache, library, refreshUserData]);

  const handleCloseModel = useCallback(() => {
    modelReqIdRef.current += 1;
    setSelectedModel(null);
    setSelectedModelPath(null);
  }, []);

  const handleCancelPrefetchFolder = useCallback(
    (folderId: string) => cache.cancelPrefetch('folder', folderId),
    [cache]
  );

  const handleConfiguredSuccess = useCallback(() => {
    setConfigured(true);
    window.location.reload();
  }, []);

  const handleCachePurged = useCallback(() => {
    cache.clearCache();
    library.clearResolvedPaths();
    void library.refreshIndex();
  }, [cache, library]);

  const isAtRoot = breadcrumbs.length === 1 && breadcrumbs[0].id === 'root';
  const isInFavoritesView =
    breadcrumbs[breadcrumbs.length - 1]?.id === 'favorites';
  const isInHistoryView =
    breadcrumbs[breadcrumbs.length - 1]?.id === 'history';
  const isGlobalSearchActive =
    searchScope === 'global' && deferredSearch.trim().length > 0;

  const effectiveEntries = useMemo<BrowseEntry[]>(() => {
    if (isInFavoritesView) {
      return favoritesToBrowseEntries(userData.favorites);
    }
    if (isAtRoot) {
      return [
        {
          id: 'favorites',
          rawName: '1.Favoris',
          displayName: `Favoris (${userData.favorites.length})`,
          isCategory: true,
          coverImageId: userData.favorites[0]?.coverImageId,
        },
        {
          id: 'history',
          rawName: '2.Historique',
          displayName: `Imprimés (${checkedCountTotal})`,
          isCategory: true,
        },
        ...currentEntries,
      ];
    }
    return currentEntries;
  }, [
    checkedCountTotal,
    currentEntries,
    isAtRoot,
    isInFavoritesView,
    userData.favorites,
  ]);

  // Résultats filtrés (soit dans le dossier courant, soit en recherche globale sur l'index complet)
  const filteredEntries = useMemo<BrowseEntry[]>(() => {
    const q = deferredSearch.trim().toLowerCase();

    if (isGlobalSearchActive) {
      const source = library.libraryIndex?.entries || [];
      return source
        .filter((entry) => {
          const favComment = favoritesById.get(entry.id)?.comment || '';
          const checkComment = userData.checked[entry.id]?.comment || '';
          const pathText = entry.pathLabels.join(' ').toLowerCase();
          return (
            entry.displayName.toLowerCase().includes(q) ||
            pathText.includes(q) ||
            favComment.toLowerCase().includes(q) ||
            checkComment.toLowerCase().includes(q)
          );
        })
        .map((entry) => ({
          id: entry.id,
          rawName: entry.rawName,
          displayName: entry.displayName,
          isCategory: entry.isCategory,
          coverImageId: entry.coverImageId,
        }));
    }

    if (!q) return effectiveEntries;
    return effectiveEntries.filter((entry) => {
      const favComment = favoritesById.get(entry.id)?.comment || '';
      const checkComment = userData.checked[entry.id]?.comment || '';
      return (
        entry.displayName.toLowerCase().includes(q) ||
        favComment.toLowerCase().includes(q) ||
        checkComment.toLowerCase().includes(q)
      );
    });
  }, [
    deferredSearch,
    effectiveEntries,
    favoritesById,
    isGlobalSearchActive,
    library.libraryIndex,
    userData.checked,
  ]);

  const displayedEntries = useMemo(
    () => filteredEntries.slice(0, visibleCount),
    [filteredEntries, visibleCount]
  );

  const topCategories = useMemo(
    () => rootEntries.filter((e) => e.isCategory),
    [rootEntries]
  );

  const activeRootId = breadcrumbs[1]?.id || 'root';
  const showLocateOnCards = isInFavoritesView || isGlobalSearchActive;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <HeaderBar
        appVersion={updater.appVersion}
        isElectron={updater.isElectron}
        updateStatus={updater.updateStatus}
        availableVersion={updater.availableVersion}
        downloadPercent={updater.downloadPercent}
        onCheckUpdates={updater.checkForUpdates}
        onDownloadUpdate={updater.downloadUpdate}
        onInstallUpdate={updater.installUpdate}
        search={search}
        searchScope={searchScope}
        indexedCount={library.libraryIndex?.entries.length || 0}
        warmStatus={library.warmStatus}
        onSearchChange={handleSearchChange}
        onSearchScopeChange={handleSearchScopeChange}
        onOpenCacheSettings={() => {
          setSettingsTab('cache');
          setShowSettingsModal(true);
        }}
        refreshing={refreshing}
        onRefreshDrive={handleRefreshDrive}
        onOpenSettings={() => {
          setSettingsTab('drive');
          setShowSettingsModal(true);
        }}
        favoritesCount={userData.favorites.length}
        checkedCountTotal={checkedCountTotal}
        topCategories={topCategories}
        activeRootId={activeRootId}
        breadcrumbs={breadcrumbs}
        getCheckedCountForFolder={getCheckedCountForFolder}
        onNavigateToFolder={navigateToFolder}
        onPrefetchFolder={cache.schedulePrefetchFolder}
        onCancelPrefetchFolder={handleCancelPrefetchFolder}
      />

      {/* Contenu principal pleine largeur */}
      <main className="w-full px-4 sm:px-8 py-8 space-y-6">
        {/* Bandeau d'état pour la recherche globale */}
        {isGlobalSearchActive && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-sky-950/25 border border-sky-500/30 rounded-2xl px-4 py-3 text-xs">
            <div className="flex items-center gap-2 text-sky-200">
              <Globe className="w-4 h-4 text-sky-400 shrink-0" />
              <span>
                Recherche globale pour <strong>« {deferredSearch} »</strong> :{' '}
                <strong>{filteredEntries.length}</strong> résultat(s)
                {library.libraryIndex
                  ? ` sur ${library.libraryIndex.entries.length} éléments indexés`
                  : ''}
              </span>
            </div>

            {!library.libraryIndex && (
              <button
                type="button"
                onClick={() => {
                  setSettingsTab('cache');
                  setShowSettingsModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-sky-500 hover:bg-sky-400 text-zinc-950 font-semibold rounded-lg transition"
              >
                <Database className="w-3.5 h-3.5" />
                {library.warmStatus?.running
                  ? 'Indexation en cours...'
                  : 'Indexer la bibliothèque'}
              </button>
            )}
          </div>
        )}

        {isInHistoryView && !isGlobalSearchActive ? (
          <HistoryView
            checkedMap={userData.checked}
            favoritesById={favoritesById}
            indexById={library.indexById}
            resolveItemPath={library.resolveItemPath}
            search={deferredSearch}
            locatingId={locatingId}
            onOpenCheckedItem={handleOpenCheckedItem}
            onLocateCheckedItem={(item) => void locateItemInTree(item.id)}
            onRemoveCheck={(id) => void removeCheck(id)}
          />
        ) : loadingFolder ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3 text-zinc-400">
            <Loader2 className="w-8 h-8 animate-spin text-sky-400" />
            <span className="text-sm">Ouverture du dossier...</span>
          </div>
        ) : displayedEntries.length === 0 ? (
          <div className="text-center py-20 text-zinc-500 space-y-3">
            <p>
              {!configured
                ? 'Configure ta connexion Google Drive pour afficher ta bibliothèque 3D.'
                : isGlobalSearchActive && !library.libraryIndex
                ? library.warmStatus?.running
                  ? `Indexation de la bibliothèque en cours (${library.warmStatus.indexedEntries} éléments trouvés)...`
                  : 'Indexe ta bibliothèque une première fois pour activer la recherche globale.'
                : isInFavoritesView
                ? 'Aucun sous-dossier en favori pour le moment.'
                : 'Aucun dossier trouvé à cet emplacement.'}
            </p>
            {!configured && (
              <button
                onClick={() => {
                  setSettingsTab('drive');
                  setShowSettingsModal(true);
                }}
                className="px-4 py-2 bg-sky-500 hover:bg-sky-400 text-zinc-950 font-semibold rounded-xl text-sm transition"
              >
                Configurer Google Drive
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 min-[2200px]:grid-cols-6 gap-6">
              {displayedEntries.map((entry) => {
                const pathLabel = showLocateOnCards
                  ? library.getPathLabel(entry.id) ||
                    favoritesById.get(entry.id)?.parentName ||
                    undefined
                  : undefined;

                return (
                  <EntryCard
                    key={entry.id}
                    entry={entry}
                    isInFavoritesView={isInFavoritesView}
                    favoriteEntry={favoritesById.get(entry.id)}
                    checkedInfo={userData.checked[entry.id]}
                    checkedCount={getCheckedCountForFolder(entry.id)}
                    pathLabel={pathLabel}
                    highlighted={highlightedEntryId === entry.id}
                    onSelect={handleEntryClick}
                    onRemoveFavorite={removeFavorite}
                    onLocate={
                      showLocateOnCards
                        ? (e) => void locateItemInTree(e.id)
                        : undefined
                    }
                    onPrefetchFolder={cache.schedulePrefetchFolder}
                    onPrefetchModel={cache.schedulePrefetchModel}
                    onCancelPrefetch={cache.cancelPrefetch}
                  />
                );
              })}
            </div>

            {visibleCount < filteredEntries.length && (
              <div className="flex justify-center pt-4">
                <button
                  onClick={() =>
                    setVisibleCount((prev) => prev + ITEMS_PER_PAGE)
                  }
                  className="px-6 py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-xl text-sm font-medium transition"
                >
                  Afficher plus ({filteredEntries.length - visibleCount}{' '}
                  restants)
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {showSettingsModal && (
        <SettingsModal
          configured={configured}
          initialTab={settingsTab}
          warmStatus={library.warmStatus}
          onStartIndexing={library.startIndexing}
          onCancelIndexing={library.cancelIndexing}
          onCachePurged={handleCachePurged}
          onClose={() => setShowSettingsModal(false)}
          onConfiguredSuccess={handleConfiguredSuccess}
        />
      )}

      {selectedModel && (
        <ModelDetailModal
          key={selectedModel.id}
          selectedModel={selectedModel}
          modelDetails={modelDetails}
          loadingDetails={loadingDetails}
          breadcrumbs={breadcrumbs}
          resolvedPath={selectedModelPath}
          favoritesById={favoritesById}
          checkedMap={userData.checked}
          checkedCountByFolderId={checkedCountByFolderId}
          onClose={handleCloseModel}
          onLocateInTree={(id) => void locateItemInTree(id)}
          onJumpToBreadcrumb={(targetId, crumbs) =>
            void jumpToResolvedBreadcrumbs(targetId, crumbs)
          }
          onSaveFavorite={saveFavorite}
          onRemoveFavorite={removeFavorite}
          onSaveCheckDate={saveCheckDate}
          onRemoveCheck={removeCheck}
          onPreloadImage={cache.preloadImage}
        />
      )}
    </div>
  );
}
