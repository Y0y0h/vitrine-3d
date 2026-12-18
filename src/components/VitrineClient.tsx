'use client';

import {
  useCallback,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { BrowseEntry, ModelDetails } from '@/lib/drive';
import type { UserMetadata } from '@/lib/userData';
import {
  ITEMS_PER_PAGE,
  favoritesToBrowseEntries,
  type BreadcrumbItem,
} from '@/types/vitrine';
import { useElectronUpdater } from '@/hooks/useElectronUpdater';
import { useClientCache } from '@/hooks/useClientCache';
import { useUserMetadata } from '@/hooks/useUserMetadata';
import HeaderBar from './vitrine/HeaderBar';
import EntryCard from './vitrine/EntryCard';
import ModelDetailModal from './vitrine/ModelDetailModal';
import SettingsModal from './vitrine/SettingsModal';
import { Loader2 } from 'lucide-react';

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

  const [rootEntries, setRootEntries] = useState<BrowseEntry[]>(initialEntries);
  const [currentEntries, setCurrentEntries] =
    useState<BrowseEntry[]>(initialEntries);
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([
    { id: 'root', label: 'Accueil' },
  ]);
  const [loadingFolder, setLoadingFolder] = useState(false);

  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [visibleCount, setVisibleCount] = useState<number>(ITEMS_PER_PAGE);
  const [refreshing, setRefreshing] = useState(false);

  // Modèle sélectionné
  const [selectedModel, setSelectedModel] = useState<BrowseEntry | null>(null);
  const [modelDetails, setModelDetails] = useState<ModelDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  // Compteurs anti-race-condition lors des clics rapides
  const navReqIdRef = useRef(0);
  const modelReqIdRef = useRef(0);

  const updater = useElectronUpdater();
  const cache = useClientCache();
  const {
    userData,
    favoritesById,
    checkedCountByFolderId,
    getCheckedCountForFolder,
    saveFavorite,
    removeFavorite,
    saveCheckDate,
    removeCheck,
    refreshUserData,
  } = useUserMetadata(initialUserData);

  const handleSearchChange = useCallback((value: string) => {
    setSearch(value);
    setVisibleCount(ITEMS_PER_PAGE);
  }, []);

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

      // Ouverture instantanée sans spinner si déjà en cache RAM (ex: préchargé au survol)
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

  const openModelViewer = useCallback(
    async (entry: BrowseEntry) => {
      const reqId = ++modelReqIdRef.current;
      setSelectedModel(entry);

      // Ouverture instantanée si le modèle est déjà dans le cache RAM client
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
    [cache]
  );

  const handleEntryClick = useCallback(
    (entry: BrowseEntry) => {
      if (entry.id === 'favorites') {
        void navigateToFolder('favorites', 'Favoris');
      } else if (entry.isCategory) {
        void navigateToFolder(entry.id, entry.displayName);
      } else {
        void openModelViewer(entry);
      }
    },
    [navigateToFolder, openModelViewer]
  );

  // Resynchronisation fluide sans rechargement brutal de la page
  const handleRefreshDrive = useCallback(async () => {
    setRefreshing(true);
    try {
      await fetch('/api/model/refresh');
      cache.clearCache();

      const activeCrumb = breadcrumbs[breadcrumbs.length - 1];
      const [freshRoot] = await Promise.all([
        cache.fetchFolder('root', true),
        refreshUserData(),
      ]);

      if (freshRoot) {
        setRootEntries(freshRoot.entries);
        if (!activeCrumb || activeCrumb.id === 'root') {
          setCurrentEntries(freshRoot.entries);
        } else if (activeCrumb.id !== 'favorites') {
          const freshCurrent = await cache.fetchFolder(activeCrumb.id, true);
          if (freshCurrent) {
            setCurrentEntries(freshCurrent.entries);
          }
        }
      }
    } finally {
      setRefreshing(false);
    }
  }, [breadcrumbs, cache, refreshUserData]);

  const handleCloseModel = useCallback(() => {
    modelReqIdRef.current += 1;
    setSelectedModel(null);
  }, []);

  const handleCancelPrefetchFolder = useCallback(
    (folderId: string) => cache.cancelPrefetch('folder', folderId),
    [cache]
  );

  const handleConfiguredSuccess = useCallback(() => {
    setConfigured(true);
    window.location.reload();
  }, []);

  const isAtRoot = breadcrumbs.length === 1 && breadcrumbs[0].id === 'root';
  const isInFavoritesView =
    breadcrumbs[breadcrumbs.length - 1]?.id === 'favorites';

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
        ...currentEntries,
      ];
    }
    return currentEntries;
  }, [currentEntries, isAtRoot, isInFavoritesView, userData.favorites]);

  const filteredEntries = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return effectiveEntries;
    return effectiveEntries.filter((entry) => {
      const favComment = favoritesById.get(entry.id)?.comment || '';
      return (
        entry.displayName.toLowerCase().includes(q) ||
        favComment.toLowerCase().includes(q)
      );
    });
  }, [deferredSearch, effectiveEntries, favoritesById]);

  const displayedEntries = useMemo(
    () => filteredEntries.slice(0, visibleCount),
    [filteredEntries, visibleCount]
  );

  const topCategories = useMemo(
    () => rootEntries.filter((e) => e.isCategory),
    [rootEntries]
  );

  const activeRootId = breadcrumbs[1]?.id || 'root';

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
        onSearchChange={handleSearchChange}
        refreshing={refreshing}
        onRefreshDrive={handleRefreshDrive}
        onOpenSettings={() => setShowSettingsModal(true)}
        favoritesCount={userData.favorites.length}
        topCategories={topCategories}
        activeRootId={activeRootId}
        breadcrumbs={breadcrumbs}
        getCheckedCountForFolder={getCheckedCountForFolder}
        onNavigateToFolder={navigateToFolder}
        onPrefetchFolder={cache.schedulePrefetchFolder}
        onCancelPrefetchFolder={handleCancelPrefetchFolder}
      />

      {/* Grille principale pleine largeur */}
      <main className="w-full px-4 sm:px-8 py-8 space-y-8">
        {loadingFolder ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3 text-zinc-400">
            <Loader2 className="w-8 h-8 animate-spin text-sky-400" />
            <span className="text-sm">Ouverture du dossier...</span>
          </div>
        ) : displayedEntries.length === 0 ? (
          <div className="text-center py-20 text-zinc-500 space-y-3">
            <p>
              {!configured
                ? 'Configure ta connexion Google Drive pour afficher ta bibliothèque 3D.'
                : isInFavoritesView
                ? 'Aucun sous-dossier en favori pour le moment.'
                : 'Aucun dossier trouvé à cet emplacement.'}
            </p>
            {!configured && (
              <button
                onClick={() => setShowSettingsModal(true)}
                className="px-4 py-2 bg-sky-500 hover:bg-sky-400 text-zinc-950 font-semibold rounded-xl text-sm transition"
              >
                Configurer Google Drive
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 min-[2200px]:grid-cols-6 gap-6">
              {displayedEntries.map((entry) => (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  isInFavoritesView={isInFavoritesView}
                  favoriteEntry={favoritesById.get(entry.id)}
                  checkedInfo={userData.checked[entry.id]}
                  checkedCount={getCheckedCountForFolder(entry.id)}
                  onSelect={handleEntryClick}
                  onRemoveFavorite={removeFavorite}
                  onPrefetchFolder={cache.schedulePrefetchFolder}
                  onPrefetchModel={cache.schedulePrefetchModel}
                  onCancelPrefetch={cache.cancelPrefetch}
                />
              ))}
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
          favoritesById={favoritesById}
          checkedMap={userData.checked}
          checkedCountByFolderId={checkedCountByFolderId}
          onClose={handleCloseModel}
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
