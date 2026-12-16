'use client';

import { useState, useEffect, useRef } from 'react';
import {
  BrowseEntry,
  FolderBrowseResult,
  ModelDetails,
  FolderNode,
  DriveItem,
} from '@/lib/drive';
import { UserMetadata, FavoriteItem } from '@/lib/userData';
import StlViewer from './StlViewer';
import {
  Search,
  Box,
  Image as ImageIcon,
  Download,
  X,
  Layers,
  FolderOpen,
  Eye,
  ChevronRight,
  RefreshCw,
  Loader2,
  Home,
  Folder,
  Star,
  CheckCircle2,
  Circle,
  Calendar,
  FileText,
  MessageSquare,
  Settings,
  Upload,
  ArrowDownCircle,
  Check,
} from 'lucide-react';

// Déclaration du pont Electron exposé par preload.js
declare global {
  interface Window {
    electronApp?: {
      getVersion: () => Promise<string>;
      checkForUpdates: () => Promise<void>;
      downloadUpdate: () => Promise<void>;
      installUpdate: () => Promise<void>;
      onUpdateStatus: (
        callback: (payload: {
          status:
            | 'checking'
            | 'available'
            | 'not-available'
            | 'downloading'
            | 'downloaded'
            | 'error';
          version?: string;
          percent?: number;
          message?: string;
        }) => void
      ) => () => void;
    };
  }
}

function findFirstStl(nodes: FolderNode[]): DriveItem | undefined {
  for (const node of nodes) {
    const directStl = node.files.find((f) => f.isStl);
    if (directStl) return directStl;
    const subStl = findFirstStl(node.subFolders);
    if (subStl) return subStl;
  }
  return undefined;
}

interface BreadcrumbItem {
  id: string;
  label: string;
}

const ITEMS_PER_PAGE = 48;

export default function VitrineClient({
  isConfigured,
  initialEntries,
  initialUserData,
}: {
  isConfigured: boolean;
  initialEntries: BrowseEntry[];
  initialUserData: UserMetadata;
}) {
  const [configured, setConfigured] = useState(isConfigured);
  const [showSettingsModal, setShowSettingsModal] = useState(!isConfigured);

  // Formulaire de configuration Google Drive (config.json local + Import/Export)
  const [cfgClientEmail, setCfgClientEmail] = useState('');
  const [cfgPrivateKey, setCfgPrivateKey] = useState('');
  const [cfgFolderId, setCfgFolderId] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [configMessage, setConfigMessage] = useState('');
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  // Gestion des mises à jour automatiques (Electron + GitHub Releases)
  const [appVersion, setAppVersion] = useState<string>('');
  const [updateStatus, setUpdateStatus] = useState<
    'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'up-to-date'
  >('idle');
  const [availableVersion, setAvailableVersion] = useState<string>('');
  const [downloadPercent, setDownloadPercent] = useState<number>(0);

  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState<number>(ITEMS_PER_PAGE);
  const [refreshing, setRefreshing] = useState(false);

  // Données persistantes Drive (Favoris & Checks datés + commentaires)
  const [userData, setUserData] = useState<UserMetadata>(initialUserData);

  // État éditeur Check (date + commentaire)
  const [datePickerNodeId, setDatePickerNodeId] = useState<string | null>(null);
  const [selectedDateInput, setSelectedDateInput] = useState<string>('');
  const [checkCommentInput, setCheckCommentInput] = useState<string>('');

  // État éditeur Favori (commentaire sur sous-dossier ou modèle principal)
  const [favEditorTargetId, setFavEditorTargetId] = useState<string | null>(null);
  const [favCommentInput, setFavCommentInput] = useState<string>('');

  // Téléchargement en lot d'un sous-dossier terminal
  const [downloadingFolderId, setDownloadingFolderId] = useState<string | null>(null);

  // Navigation hiérarchique
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([
    { id: 'root', label: 'Accueil' },
  ]);
  const [currentEntries, setCurrentEntries] = useState<BrowseEntry[]>(initialEntries);
  const [loadingFolder, setLoadingFolder] = useState(false);

  // Modèle sélectionné
  const [selectedModel, setSelectedModel] = useState<BrowseEntry | null>(null);
  const [modelDetails, setModelDetails] = useState<ModelDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const [activeTab, setActiveTab] = useState<'3d' | 'images'>('images');
  const [selectedStlId, setSelectedStlId] = useState<string>('');
  const [selectedImgId, setSelectedImgId] = useState<string>('');
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});

  // Écoute des événements de mise à jour Electron
  useEffect(() => {
    if (typeof window === 'undefined' || !window.electronApp) return;

    window.electronApp.getVersion().then(setAppVersion).catch(() => {});

    const unsubscribe = window.electronApp.onUpdateStatus((payload) => {
      if (payload.status === 'checking') {
        setUpdateStatus('checking');
      } else if (payload.status === 'available') {
        setUpdateStatus('available');
        setAvailableVersion(payload.version || '');
      } else if (payload.status === 'downloading') {
        setUpdateStatus('downloading');
        setDownloadPercent(Math.round(payload.percent || 0));
      } else if (payload.status === 'downloaded') {
        setUpdateStatus('downloaded');
        setAvailableVersion(payload.version || availableVersion);
      } else if (payload.status === 'not-available') {
        setUpdateStatus('up-to-date');
        setTimeout(() => setUpdateStatus('idle'), 5000);
      } else if (payload.status === 'error') {
        setUpdateStatus('idle');
        alert(`Vérification MàJ : ${payload.message || 'Impossible de joindre GitHub'}`);
      }
    });

    return unsubscribe;
  }, [availableVersion]);

  // Charger les valeurs actuelles quand on ouvre la fenêtre des paramètres
  const openSettingsModal = async () => {
    setConfigMessage('');
    setShowSettingsModal(true);
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        const data = await res.json();
        setCfgClientEmail(data.clientEmail || '');
        setCfgPrivateKey(data.privateKey || '');
        setCfgFolderId(data.folderId || '');
      }
    } catch {
      // ignorer
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setConfigMessage('');
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientEmail: cfgClientEmail,
          privateKey: cfgPrivateKey,
          folderId: cfgFolderId,
        }),
      });
      if (res.ok) {
        setConfigured(true);
        window.location.reload();
      } else {
        const txt = await res.text();
        setConfigMessage(txt || 'Erreur lors de la sauvegarde.');
      }
    } finally {
      setSavingConfig(false);
    }
  };

  // Exporter config.json pour le copier sur un autre ordinateur
  const handleExportConfig = () => {
    const payload = JSON.stringify(
      {
        clientEmail: cfgClientEmail.trim(),
        privateKey: cfgPrivateKey.replace(/\\n/g, '\n').trim(),
        folderId: cfgFolderId.trim(),
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vitrine-stl-config.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Importer un fichier vitrine-stl-config.json depuis un autre PC
  const handleImportConfigFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(String(event.target?.result || '{}'));
        if (parsed.clientEmail) setCfgClientEmail(parsed.clientEmail);
        if (parsed.privateKey) setCfgPrivateKey(parsed.privateKey);
        if (parsed.folderId) setCfgFolderId(parsed.folderId);
        setConfigMessage('Fichier importé ! Clique sur « Enregistrer et connecter ».');
      } catch {
        setConfigMessage('Fichier JSON invalide.');
      }
    };
    reader.readAsText(file);
  };

  const getTodayISO = () => new Date().toISOString().split('T')[0];

  const formatDisplayDate = (isoDate: string) => {
    const [y, m, d] = isoDate.split('-');
    return y && m && d ? `${d}/${m}/${y}` : isoDate;
  };

  const getCheckedCountForFolder = (folderId: string): number => {
    const allChecked = Object.values(userData.checked);
    if (folderId === 'favorites') {
      return allChecked.filter((item) =>
        userData.favorites.some(
          (fav) =>
            fav.id === item.id ||
            (Array.isArray(item.ancestorIds) && item.ancestorIds.includes(fav.id))
        )
      ).length;
    }
    return allChecked.filter(
      (item) =>
        item.id === folderId ||
        (Array.isArray(item.ancestorIds) && item.ancestorIds.includes(folderId))
    ).length;
  };

  const handleRefreshDrive = async () => {
    setRefreshing(true);
    await fetch('/api/model/refresh');
    window.location.reload();
  };

  const handleOpenFavoriteEditor = (e: React.MouseEvent, targetId: string) => {
    e.stopPropagation();
    setDatePickerNodeId(null);
    if (favEditorTargetId === targetId) {
      setFavEditorTargetId(null);
      return;
    }
    const existing = userData.favorites.find((f) => f.id === targetId);
    setFavCommentInput(existing?.comment || '');
    setFavEditorTargetId(targetId);
  };

  const handleSaveFavorite = async (
    e: React.MouseEvent,
    baseItem: Omit<FavoriteItem, 'addedAt' | 'comment'>
  ) => {
    e.stopPropagation();
    const previousData = userData;
    const existing = userData.favorites.find((f) => f.id === baseItem.id);
    const cleanedComment = favCommentInput.trim() || undefined;

    const itemToSave: FavoriteItem = {
      ...baseItem,
      addedAt: existing?.addedAt || getTodayISO(),
      comment: cleanedComment,
    };

    const optimisticFavorites = existing
      ? userData.favorites.map((f) => (f.id === baseItem.id ? itemToSave : f))
      : [itemToSave, ...userData.favorites];

    setFavEditorTargetId(null);
    setUserData({
      ...userData,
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
  };

  const handleRemoveFavorite = async (e: React.MouseEvent, targetId: string) => {
    e.stopPropagation();
    const previousData = userData;

    setFavEditorTargetId(null);
    setUserData({
      ...userData,
      favorites: userData.favorites.filter((f) => f.id !== targetId),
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
  };

  const handleOpenCheckPicker = (e: React.MouseEvent, node: FolderNode) => {
    e.stopPropagation();
    setFavEditorTargetId(null);
    if (datePickerNodeId === node.id) {
      setDatePickerNodeId(null);
      return;
    }
    const existing = userData.checked[node.id];
    setSelectedDateInput(existing?.date || getTodayISO());
    setCheckCommentInput(existing?.comment || '');
    setDatePickerNodeId(node.id);
  };

  const handleSaveCheckDate = async (
    e: React.MouseEvent,
    node: FolderNode,
    parentChainIds: string[]
  ) => {
    e.stopPropagation();
    const previousData = userData;
    const chosenDate = selectedDateInput || getTodayISO();
    const cleanedComment = checkCommentInput.trim() || undefined;

    const ancestorIds = Array.from(
      new Set([
        ...breadcrumbs.map((b) => b.id).filter((id) => id !== 'root' && id !== 'favorites'),
        ...(selectedModel ? [selectedModel.id] : []),
        ...parentChainIds,
        node.id,
      ])
    );

    setDatePickerNodeId(null);
    setUserData({
      ...userData,
      checked: {
        ...userData.checked,
        [node.id]: {
          id: node.id,
          name: node.name,
          date: chosenDate,
          ancestorIds,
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
          id: node.id,
          name: node.name,
          date: chosenDate,
          ancestorIds,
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
  };

  const handleRemoveCheck = async (e: React.MouseEvent, nodeId: string) => {
    e.stopPropagation();
    const previousData = userData;

    setDatePickerNodeId(null);
    const nextChecked = { ...userData.checked };
    delete nextChecked[nodeId];
    setUserData({
      ...userData,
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
  };

  const handleDownloadFolderFiles = async (
    e: React.MouseEvent,
    node: FolderNode
  ) => {
    e.stopPropagation();
    if (downloadingFolderId || node.files.length === 0) return;

    setDownloadingFolderId(node.id);
    try {
      for (const file of node.files) {
        const link = document.createElement('a');
        link.href = `/api/file/${file.id}?download=1`;
        link.download = file.name;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        await new Promise((resolve) => setTimeout(resolve, 350));
      }
    } finally {
      setDownloadingFolderId(null);
    }
  };

  const getFavoriteEntries = (): BrowseEntry[] =>
    userData.favorites.map((fav) => ({
      id: fav.id,
      rawName: fav.name,
      displayName: fav.name,
      isCategory: false,
      coverImageId: fav.coverImageId,
    }));

  const navigateToFolder = async (
    targetId: string,
    targetLabel: string,
    existingIndex?: number
  ) => {
    setSearch('');
    setVisibleCount(ITEMS_PER_PAGE);

    if (targetId === 'root') {
      setBreadcrumbs([{ id: 'root', label: 'Accueil' }]);
      setCurrentEntries(initialEntries);
      return;
    }

    if (targetId === 'favorites') {
      setBreadcrumbs([
        { id: 'root', label: 'Accueil' },
        { id: 'favorites', label: 'Favoris' },
      ]);
      setCurrentEntries(getFavoriteEntries());
      return;
    }

    setLoadingFolder(true);
    try {
      const res = await fetch(`/api/browse/${targetId}`);
      if (res.ok) {
        const data: FolderBrowseResult = await res.json();
        setCurrentEntries(data.entries);

        if (typeof existingIndex === 'number') {
          setBreadcrumbs((prev) => prev.slice(0, existingIndex + 1));
        } else {
          setBreadcrumbs((prev) => [...prev, { id: targetId, label: targetLabel }]);
        }
      }
    } finally {
      setLoadingFolder(false);
    }
  };

  const openModelViewer = async (entry: BrowseEntry) => {
    setSelectedModel(entry);
    setModelDetails(null);
    setOpenFolders({});
    setDatePickerNodeId(null);
    setFavEditorTargetId(null);
    setLoadingDetails(true);
    setSelectedImgId(entry.coverImageId || '');
    setActiveTab('images');

    try {
      const res = await fetch(`/api/model/${entry.id}`);
      if (res.ok) {
        const data: ModelDetails = await res.json();
        setModelDetails(data);

        const firstStl = findFirstStl(data.folderTree || []);
        setSelectedStlId(firstStl ? firstStl.id : '');

        if (data.images.length > 0) {
          setActiveTab('images');
          setSelectedImgId(data.images[0].id);
        } else if (firstStl) {
          setActiveTab('3d');
        }
      }
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleEntryClick = (entry: BrowseEntry) => {
    if (entry.id === 'favorites') {
      navigateToFolder('favorites', 'Favoris');
    } else if (entry.isCategory) {
      navigateToFolder(entry.id, entry.displayName);
    } else {
      openModelViewer(entry);
    }
  };

  const toggleFolder = (folderId: string, folderImages?: DriveItem[]) => {
    const willOpen = !openFolders[folderId];
    setOpenFolders((prev) => ({
      ...prev,
      [folderId]: willOpen,
    }));

    if (willOpen && folderImages && folderImages.length > 0) {
      setSelectedImgId(folderImages[0].id);
      setActiveTab('images');
    }
  };

  const previewFolderImage = (e: React.MouseEvent, imgId: string) => {
    e.stopPropagation();
    setSelectedImgId(imgId);
    setActiveTab('images');
  };

  const previewStl = (stlId: string) => {
    setSelectedStlId(stlId);
    setActiveTab('3d');
  };

  const formatSize = (bytes?: string) => {
    if (!bytes) return '';
    const mb = Number(bytes) / (1024 * 1024);
    return mb >= 1 ? `${mb.toFixed(1)} Mo` : `${(Number(bytes) / 1024).toFixed(0)} Ko`;
  };

  const isAtRoot = breadcrumbs.length === 1 && breadcrumbs[0].id === 'root';
  const isInFavoritesView =
    breadcrumbs[breadcrumbs.length - 1]?.id === 'favorites';

  const effectiveEntries: BrowseEntry[] = isInFavoritesView
    ? getFavoriteEntries()
    : isAtRoot
    ? [
        {
          id: 'favorites',
          rawName: '1.Favoris',
          displayName: `Favoris (${userData.favorites.length})`,
          isCategory: true,
          coverImageId: userData.favorites[0]?.coverImageId,
        },
        ...currentEntries,
      ]
    : currentEntries;

  const filteredEntries = effectiveEntries.filter((e) => {
    const favComment =
      userData.favorites.find((f) => f.id === e.id)?.comment || '';
    const q = search.toLowerCase();
    return (
      e.displayName.toLowerCase().includes(q) ||
      favComment.toLowerCase().includes(q)
    );
  });
  const displayedEntries = filteredEntries.slice(0, visibleCount);

  const topCategories = initialEntries.filter((e) => e.isCategory);
  const activeRootId = breadcrumbs[1]?.id || 'root';

  const renderFolderNode = (
    node: FolderNode,
    depth = 0,
    parentChainIds: string[] = []
  ) => {
    const isOpen = !!openFolders[node.id];
    const nodeImages = node.images || [];
    const nodeSubFolders = node.subFolders || [];
    const favoriteInfo = userData.favorites.find((f) => f.id === node.id);
    const isFavorite = !!favoriteInfo;
    const checkedInfo = userData.checked[node.id];
    const subCheckedCount = getCheckedCountForFolder(node.id);
    const isPickingDate = datePickerNodeId === node.id;
    const isEditingFavorite = favEditorTargetId === node.id;
    const isLeafFolder = nodeSubFolders.length === 0 && node.files.length > 0;

    return (
      <div
        key={node.id}
        className={`rounded-xl overflow-hidden border ${
          checkedInfo
            ? 'bg-emerald-950/20 border-emerald-800/60'
            : depth === 0
            ? 'bg-zinc-950/60 border-zinc-800'
            : 'bg-zinc-900/60 border-zinc-800/80'
        }`}
      >
        <div
          onClick={() => toggleFolder(node.id, nodeImages)}
          className="w-full flex items-center justify-between p-3 hover:bg-zinc-800/50 transition cursor-pointer gap-2"
        >
          <div className="flex flex-col min-w-0 flex-1 gap-1">
            <div className="flex items-center gap-2 text-sm font-semibold min-w-0">
              <ChevronRight
                className={`w-4 h-4 text-zinc-400 transition-transform duration-200 shrink-0 ${
                  isOpen ? 'rotate-90' : ''
                }`}
              />
              <FolderOpen
                className={`w-4 h-4 shrink-0 ${
                  checkedInfo
                    ? 'text-emerald-400'
                    : depth === 0
                    ? 'text-sky-400'
                    : 'text-indigo-400'
                }`}
              />
              <span
                className={`truncate ${
                  checkedInfo
                    ? 'text-emerald-300'
                    : depth === 0
                    ? 'text-sky-400'
                    : 'text-zinc-200'
                }`}
              >
                {node.name}
              </span>

              {!checkedInfo && subCheckedCount > 0 && (
                <span
                  title={`${subCheckedCount} élément(s) réalisé(s) dans ce dossier`}
                  className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-emerald-500 text-zinc-950 text-[11px] font-bold shrink-0"
                >
                  {subCheckedCount}
                </span>
              )}
            </div>

            {(favoriteInfo?.comment || checkedInfo?.comment) && (
              <div className="pl-6 flex flex-wrap items-center gap-1.5 text-[11px]">
                {favoriteInfo?.comment && (
                  <span
                    onClick={(e) => handleOpenFavoriteEditor(e, node.id)}
                    title="Modifier le commentaire du favori"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-amber-300 hover:bg-amber-500/20 max-w-full"
                  >
                    <Star className="w-2.5 h-2.5 fill-amber-400 shrink-0" />
                    <span className="truncate">{favoriteInfo.comment}</span>
                  </span>
                )}
                {checkedInfo?.comment && (
                  <span
                    onClick={(e) => handleOpenCheckPicker(e, node)}
                    title="Modifier le commentaire du check"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 hover:bg-emerald-500/20 max-w-full"
                  >
                    <MessageSquare className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{checkedInfo.comment}</span>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {checkedInfo && (
              <span
                onClick={(e) => handleOpenCheckPicker(e, node)}
                title={
                  checkedInfo.comment
                    ? `${checkedInfo.comment} — Cliquer pour modifier`
                    : 'Modifier la date ou le commentaire'
                }
                className="hidden sm:flex items-center gap-1 text-[11px] font-medium text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full hover:bg-emerald-500/25"
              >
                <Calendar className="w-3 h-3" />
                {formatDisplayDate(checkedInfo.date)}
              </span>
            )}

            {nodeImages.length > 0 && (
              <div className="flex items-center gap-1">
                {nodeImages.slice(0, 2).map((img) => (
                  <img
                    key={img.id}
                    src={`/api/file/${img.id}?thumb=1`}
                    alt={img.name}
                    title={`Afficher ${img.name}`}
                    onClick={(e) => previewFolderImage(e, img.id)}
                    className={`w-8 h-8 object-contain bg-zinc-950 rounded-lg border transition hover:scale-105 ${
                      selectedImgId === img.id && activeTab === 'images'
                        ? 'border-emerald-400 ring-1 ring-emerald-400'
                        : 'border-zinc-700 hover:border-emerald-400'
                    }`}
                  />
                ))}
              </div>
            )}

            {isLeafFolder && (
              <button
                type="button"
                disabled={downloadingFolderId === node.id}
                onClick={(e) => handleDownloadFolderFiles(e, node)}
                title={`Télécharger les ${node.files.length} fichiers de ce dossier`}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500 hover:text-zinc-950 text-emerald-300 border border-emerald-500/30 text-[11px] font-medium transition disabled:opacity-50"
              >
                {downloadingFolderId === node.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">Tout ({node.files.length})</span>
              </button>
            )}

            <button
              type="button"
              onClick={(e) => handleOpenFavoriteEditor(e, node.id)}
              title={
                isFavorite
                  ? 'Modifier le commentaire ou retirer des favoris'
                  : 'Ajouter aux favoris avec un commentaire'
              }
              className={`p-1.5 rounded-lg transition ${
                isFavorite
                  ? 'text-amber-400 bg-amber-500/15 hover:bg-amber-500/25'
                  : 'text-zinc-500 hover:text-amber-300 hover:bg-zinc-800'
              }`}
            >
              <Star className={`w-4 h-4 ${isFavorite ? 'fill-amber-400' : ''}`} />
            </button>

            <button
              type="button"
              onClick={(e) => handleOpenCheckPicker(e, node)}
              title={
                checkedInfo
                  ? `Fait le ${formatDisplayDate(checkedInfo.date)} (cliquer pour modifier)`
                  : 'Marquer comme fait / imprimé'
              }
              className={`p-1.5 rounded-lg transition ${
                checkedInfo
                  ? 'text-emerald-400 bg-emerald-500/15 hover:bg-emerald-500/25'
                  : 'text-zinc-500 hover:text-emerald-300 hover:bg-zinc-800'
              }`}
            >
              {checkedInfo ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Circle className="w-4 h-4" />
              )}
            </button>

            <span className="text-xs text-zinc-400 bg-zinc-900 px-2 py-0.5 rounded-full border border-zinc-800">
              {node.totalFilesCount}
            </span>
          </div>
        </div>

        {isEditingFavorite && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="px-3.5 py-2.5 bg-zinc-900 border-t border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />
              <input
                type="text"
                value={favCommentInput}
                onChange={(e) => setFavCommentInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleSaveFavorite(e as unknown as React.MouseEvent, {
                      id: node.id,
                      name: node.name,
                      parentName: selectedModel?.displayName || '',
                      coverImageId:
                        node.images?.[0]?.id || selectedModel?.coverImageId,
                    });
                  }
                }}
                placeholder="Commentaire favori (optionnel, ex: Résine grise, cadeau...)"
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400"
                autoFocus
              />
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={(e) =>
                  handleSaveFavorite(e, {
                    id: node.id,
                    name: node.name,
                    parentName: selectedModel?.displayName || '',
                    coverImageId:
                      node.images?.[0]?.id || selectedModel?.coverImageId,
                  })
                }
                className="px-3 py-1 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold rounded-lg transition"
              >
                {isFavorite ? 'Enregistrer' : 'Ajouter aux favoris'}
              </button>
              {isFavorite && (
                <button
                  type="button"
                  onClick={(e) => handleRemoveFavorite(e, node.id)}
                  className="px-2.5 py-1 bg-red-500/15 hover:bg-red-500/25 text-red-300 rounded-lg transition"
                >
                  Retirer
                </button>
              )}
              <button
                type="button"
                onClick={() => setFavEditorTargetId(null)}
                className="px-2 py-1 text-zinc-400 hover:text-zinc-200"
              >
                Annuler
              </button>
            </div>
          </div>
        )}

        {isPickingDate && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="px-3.5 py-2.5 bg-zinc-900 border-t border-emerald-500/30 flex flex-col gap-2 text-xs"
          >
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="flex items-center gap-2 shrink-0">
                <Calendar className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-zinc-300">Date :</span>
                <input
                  type="date"
                  value={selectedDateInput}
                  onChange={(e) => setSelectedDateInput(e.target.value)}
                  className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex items-center gap-2 flex-1 min-w-0">
                <MessageSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <input
                  type="text"
                  value={checkCommentInput}
                  onChange={(e) => setCheckCommentInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handleSaveCheckDate(
                        e as unknown as React.MouseEvent,
                        node,
                        parentChainIds
                      );
                    }
                  }}
                  placeholder="Note d'impression (optionnel, ex: Échelle 120%, offert à...)"
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={(e) => handleSaveCheckDate(e, node, parentChainIds)}
                className="px-3 py-1 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold rounded-lg transition"
              >
                Valider
              </button>
              {checkedInfo && (
                <button
                  type="button"
                  onClick={(e) => handleRemoveCheck(e, node.id)}
                  className="px-2.5 py-1 bg-red-500/15 hover:bg-red-500/25 text-red-300 rounded-lg transition"
                >
                  Décocher
                </button>
              )}
              <button
                type="button"
                onClick={() => setDatePickerNodeId(null)}
                className="px-2 py-1 text-zinc-400 hover:text-zinc-200"
              >
                Annuler
              </button>
            </div>
          </div>
        )}

        {isOpen && (
          <div className="p-3 pt-2 border-t border-zinc-800/60 space-y-2.5">
            {nodeSubFolders.length > 0 && (
              <div className="space-y-2 pl-2 sm:pl-3 border-l-2 border-zinc-800">
                {nodeSubFolders.map((subNode) =>
                  renderFolderNode(subNode, depth + 1, [...parentChainIds, node.id])
                )}
              </div>
            )}

            {node.files.length > 0 && (
              <div className="grid grid-cols-1 gap-2">
                {node.files.map((file) => {
                  const isPdfFile =
                    file.isPdf || file.name.toLowerCase().endsWith('.pdf');

                  return (
                    <div
                      key={file.id}
                      className={`flex items-center justify-between p-2.5 rounded-xl border text-sm transition ${
                        selectedStlId === file.id && activeTab === '3d'
                          ? 'bg-sky-500/10 border-sky-500/50'
                          : 'bg-zinc-900 border-zinc-800'
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate font-medium text-zinc-200 text-xs">
                          {file.name}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {formatSize(file.size)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {file.isStl && (
                          <button
                            onClick={() => previewStl(file.id)}
                            title="Afficher en 3D"
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-zinc-800 hover:bg-sky-500 hover:text-zinc-950 text-zinc-200 rounded-lg text-xs font-medium transition"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            3D
                          </button>
                        )}
                        {isPdfFile && (
                          <a
                            href={`/api/file/${file.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Ouvrir le PDF dans la visionneuse"
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-zinc-800 hover:bg-rose-500 hover:text-zinc-950 text-rose-300 rounded-lg text-xs font-medium transition"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            PDF
                          </a>
                        )}
                        <a
                          href={`/api/file/${file.id}?download=1`}
                          title="Télécharger le fichier"
                          className="p-1.5 bg-zinc-800 hover:bg-emerald-500 hover:text-zinc-950 text-zinc-200 rounded-lg transition"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const selectedModelFavoriteInfo = selectedModel
    ? userData.favorites.find((f) => f.id === selectedModel.id)
    : undefined;
  const isSelectedModelFavorite = !!selectedModelFavoriteInfo;
  const isEditingSelectedModelFav =
    !!selectedModel && favEditorTargetId === selectedModel.id;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Barre supérieure pleine largeur */}
      <header className="sticky top-0 z-10 bg-zinc-950/85 backdrop-blur border-b border-zinc-800">
        <div className="w-full px-4 sm:px-8 py-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div
              onClick={() => navigateToFolder('root', 'Accueil')}
              className="flex items-center gap-2.5 cursor-pointer"
            >
              <Layers className="w-6 h-6 text-sky-400" />
              <h1 className="text-xl font-bold tracking-tight">Ma Vitrine STL & Images</h1>
              {appVersion && (
                <span className="text-[11px] font-mono text-zinc-500 bg-zinc-900 border border-zinc-800 px-2 py-0.5 rounded-full">
                  v{appVersion}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-72">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setVisibleCount(ITEMS_PER_PAGE);
                  }}
                  placeholder="Filtrer ce dossier..."
                  className="w-full pl-9 pr-4 py-2 bg-zinc-900 border border-zinc-800 rounded-xl text-sm focus:outline-none focus:border-sky-500"
                />
              </div>

              {/* Bouton Mise à jour GitHub (Electron) */}
              {typeof window !== 'undefined' && window.electronApp && (
                <>
                  {updateStatus === 'available' && (
                    <button
                      onClick={() => window.electronApp?.downloadUpdate()}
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
                      onClick={() => window.electronApp?.installUpdate()}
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
                      onClick={() => window.electronApp?.checkForUpdates()}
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

              <button
                onClick={handleRefreshDrive}
                disabled={refreshing}
                title="Resynchroniser les dossiers Google Drive"
                className="flex items-center gap-1.5 px-3 py-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs text-zinc-300 transition shrink-0"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-sky-400' : ''}`} />
                <span className="hidden md:inline">Actualiser</span>
              </button>

              <button
                onClick={openSettingsModal}
                title="Paramètres Google Drive & Export/Import multi-PC"
                className="p-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-zinc-300 transition shrink-0"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Menu rapide : Accueil + Favoris + Rubriques niveau 1 */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              onClick={() => navigateToFolder('root', 'Accueil')}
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
              onClick={() => navigateToFolder('favorites', 'Favoris')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition shrink-0 ${
                activeRootId === 'favorites'
                  ? 'bg-amber-400 text-zinc-950 font-semibold'
                  : 'bg-zinc-900 text-amber-300 border border-amber-500/30 hover:border-amber-400/60'
              }`}
            >
              <Star className="w-3.5 h-3.5 fill-current" />
              Favoris ({userData.favorites.length})
            </button>

            {topCategories.map((cat) => {
              const catCheckedCount = getCheckedCountForFolder(cat.id);
              return (
                <button
                  key={cat.id}
                  onClick={() => navigateToFolder(cat.id, cat.displayName, 0)}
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
                  <div key={`${crumb.id}-${idx}`} className="flex items-center gap-1.5 shrink-0">
                    {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-zinc-600" />}
                    <button
                      onClick={() =>
                        !isLast && navigateToFolder(crumb.id, crumb.label, idx)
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
                onClick={openSettingsModal}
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
                const isFavFolder = entry.id === 'favorites';
                const favoriteEntry = userData.favorites.find(
                  (f) => f.id === entry.id
                );
                const isFavoritedEntry = !!favoriteEntry;
                const checkedInfo = userData.checked[entry.id];
                const checkedCount = getCheckedCountForFolder(entry.id);

                return (
                  <div
                    key={entry.id}
                    onClick={() => handleEntryClick(entry)}
                    className={`group cursor-pointer rounded-2xl overflow-hidden transition flex flex-col border ${
                      isFavFolder
                        ? 'bg-amber-950/20 border-amber-500/40 hover:border-amber-400'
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
                          className="w-full h-full object-contain group-hover:scale-105 transition duration-300"
                        />
                      ) : isFavFolder ? (
                        <Star className="w-12 h-12 text-amber-400 fill-amber-400/30" />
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

                      {!isFavFolder && (isInFavoritesView || isFavoritedEntry) && (
                        <button
                          type="button"
                          onClick={(e) => handleRemoveFavorite(e, entry.id)}
                          title="Retirer des favoris"
                          className="absolute top-2.5 right-2.5 p-2 rounded-xl bg-zinc-950/85 hover:bg-zinc-900 text-amber-400 border border-amber-400/40 shadow transition"
                        >
                          <Star className="w-4 h-4 fill-amber-400" />
                        </button>
                      )}

                      {checkedInfo && (
                        <span className="absolute bottom-2.5 right-2.5 flex items-center gap-1 bg-emerald-500 text-zinc-950 text-[11px] font-bold px-2.5 py-1 rounded-lg shadow">
                          <CheckCircle2 className="w-3 h-3" />
                          {formatDisplayDate(checkedInfo.date)}
                        </span>
                      )}
                    </div>

                    <div className="p-4 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <h2
                          className={`font-semibold text-base truncate transition ${
                            isFavFolder
                              ? 'text-amber-300 group-hover:text-amber-200'
                              : entry.isCategory
                              ? 'text-zinc-100 group-hover:text-amber-400'
                              : 'text-zinc-100 group-hover:text-sky-400'
                          }`}
                        >
                          {entry.displayName}
                        </h2>
                        {(entry.isCategory || isFavFolder) && (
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
              })}
            </div>

            {visibleCount < filteredEntries.length && (
              <div className="flex justify-center pt-4">
                <button
                  onClick={() => setVisibleCount((prev) => prev + ITEMS_PER_PAGE)}
                  className="px-6 py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-xl text-sm font-medium transition"
                >
                  Afficher plus ({filteredEntries.length - visibleCount} restants)
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {/* MODALE PARAMÈTRES GOOGLE DRIVE & EXPORT/IMPORT MULTI-PC */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Settings className="w-5 h-5 text-sky-400" />
                <h2 className="text-lg font-bold">Configuration Google Drive locale</h2>
              </div>
              {configured && (
                <button
                  onClick={() => setShowSettingsModal(false)}
                  className="p-1.5 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-zinc-300"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Ces identifiants sont stockés uniquement en local sur cet ordinateur. Pour installer l&apos;application sur un autre PC sans ressaisir tes clés, utilise le bouton <strong>Exporter</strong> puis <strong>Importer</strong>.
            </p>

            {/* Boutons Import / Export JSON */}
            <div className="flex items-center gap-2">
              <input
                ref={importFileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportConfigFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => importFileInputRef.current?.click()}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-xl text-xs font-medium text-zinc-200 transition"
              >
                <Upload className="w-3.5 h-3.5 text-sky-400" />
                Importer config (.json)
              </button>

              <button
                type="button"
                disabled={!cfgClientEmail || !cfgPrivateKey || !cfgFolderId}
                onClick={handleExportConfig}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-xl text-xs font-medium text-zinc-200 transition disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                Exporter config (.json)
              </button>
            </div>

            <form onSubmit={handleSaveConfig} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Google Client Email (Compte de service)
                </label>
                <input
                  type="email"
                  required
                  value={cfgClientEmail}
                  onChange={(e) => setCfgClientEmail(e.target.value)}
                  placeholder="...@...iam.gserviceaccount.com"
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-700 rounded-xl text-xs focus:outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  ID du dossier racine Google Drive
                </label>
                <input
                  type="text"
                  required
                  value={cfgFolderId}
                  onChange={(e) => setCfgFolderId(e.target.value)}
                  placeholder="1AbCdEfGhIjKlMnOpQrStUvWxYz..."
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-700 rounded-xl text-xs focus:outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Google Private Key
                </label>
                <textarea
                  required
                  rows={4}
                  value={cfgPrivateKey}
                  onChange={(e) => setCfgPrivateKey(e.target.value)}
                  placeholder="-----BEGIN PRIVATE KEY-----..."
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-700 rounded-xl text-xs font-mono focus:outline-none focus:border-sky-500"
                />
              </div>

              {configMessage && (
                <p className="text-xs text-amber-300">{configMessage}</p>
              )}

              <button
                type="submit"
                disabled={savingConfig}
                className="w-full py-2.5 bg-sky-500 hover:bg-sky-400 text-zinc-950 font-semibold rounded-xl text-sm transition disabled:opacity-50"
              >
                {savingConfig
                  ? 'Connexion en cours...'
                  : 'Enregistrer et connecter'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modale de détail à 2 colonnes (pleine largeur) */}
      {selectedModel && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl w-[96vw] h-[94vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex flex-col border-b border-zinc-800 shrink-0">
              <div className="flex items-start justify-between gap-4 px-6 py-4">
                <div className="min-w-0 flex items-center gap-3">
                  <div className="min-w-0">
                    <span className="text-xs font-medium text-sky-400">
                      {breadcrumbs.map((b) => b.label).join(' / ')}
                    </span>
                    <h2 className="text-xl sm:text-2xl font-bold truncate">
                      {selectedModel.displayName}
                    </h2>
                    {modelDetails?.description && (
                      <p className="text-xs text-zinc-400 mt-0.5 line-clamp-1">
                        {modelDetails.description}
                      </p>
                    )}
                    {selectedModelFavoriteInfo?.comment && (
                      <p
                        onClick={(e) =>
                          handleOpenFavoriteEditor(e, selectedModel.id)
                        }
                        className="text-xs text-amber-300 mt-1 cursor-pointer hover:underline"
                      >
                        ★ {selectedModelFavoriteInfo.comment}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) =>
                      handleOpenFavoriteEditor(e, selectedModel.id)
                    }
                    title={
                      isSelectedModelFavorite
                        ? 'Modifier le commentaire ou retirer des favoris'
                        : 'Ajouter ce modèle aux favoris avec un commentaire'
                    }
                    className={`p-2 rounded-xl border transition shrink-0 ${
                      isSelectedModelFavorite
                        ? 'text-amber-400 bg-amber-500/15 border-amber-500/40 hover:bg-amber-500/25'
                        : 'text-zinc-400 bg-zinc-800 border-zinc-700 hover:text-amber-300'
                    }`}
                  >
                    <Star
                      className={`w-5 h-5 ${
                        isSelectedModelFavorite ? 'fill-amber-400' : ''
                      }`}
                    />
                  </button>
                </div>

                <button
                  onClick={() => setSelectedModel(null)}
                  className="p-2 bg-zinc-800 hover:bg-zinc-700 rounded-xl text-zinc-300 shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {isEditingSelectedModelFav && (
                <div className="px-6 py-2.5 bg-zinc-950/70 border-t border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />
                    <input
                      type="text"
                      value={favCommentInput}
                      onChange={(e) => setFavCommentInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          handleSaveFavorite(
                            e as unknown as React.MouseEvent,
                            {
                              id: selectedModel.id,
                              name: selectedModel.displayName,
                              parentName: '',
                              coverImageId:
                                modelDetails?.images?.[0]?.id ||
                                selectedModel.coverImageId,
                            }
                          );
                        }
                      }}
                      placeholder="Commentaire favori pour ce modèle (optionnel)..."
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400"
                      autoFocus
                    />
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) =>
                        handleSaveFavorite(e, {
                          id: selectedModel.id,
                          name: selectedModel.displayName,
                          parentName: '',
                          coverImageId:
                            modelDetails?.images?.[0]?.id ||
                            selectedModel.coverImageId,
                        })
                      }
                      className="px-3 py-1 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold rounded-lg transition"
                    >
                      {isSelectedModelFavorite
                        ? 'Enregistrer'
                        : 'Ajouter aux favoris'}
                    </button>
                    {isSelectedModelFavorite && (
                      <button
                        type="button"
                        onClick={(e) =>
                          handleRemoveFavorite(e, selectedModel.id)
                        }
                        className="px-2.5 py-1 bg-red-500/15 hover:bg-red-500/25 text-red-300 rounded-lg transition"
                      >
                        Retirer
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setFavEditorTargetId(null)}
                      className="px-2 py-1 text-zinc-400 hover:text-zinc-200"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              )}
            </div>

            {loadingDetails || !modelDetails ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 text-zinc-400">
                <Loader2 className="w-8 h-8 animate-spin text-sky-400" />
                <span className="text-sm">Chargement de l&apos;arborescence et des fichiers...</span>
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
                {/* COLONNE GAUCHE FIXE */}
                <div className="lg:w-[54%] p-4 sm:p-6 border-b lg:border-b-0 lg:border-r border-zinc-800 flex flex-col gap-3 shrink-0 bg-zinc-900/50">
                  <div className="flex gap-2">
                    {modelDetails.images.length > 0 && (
                      <button
                        onClick={() => setActiveTab('images')}
                        className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition ${
                          activeTab === 'images'
                            ? 'bg-emerald-500 text-zinc-950'
                            : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                        }`}
                      >
                        <ImageIcon className="w-4 h-4" />
                        Photos ({modelDetails.images.length})
                      </button>
                    )}
                    {selectedStlId && (
                      <button
                        onClick={() => setActiveTab('3d')}
                        className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition ${
                          activeTab === '3d'
                            ? 'bg-sky-500 text-zinc-950'
                            : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                        }`}
                      >
                        <Box className="w-4 h-4" />
                        Visionneuse 3D
                      </button>
                    )}
                  </div>

                  {activeTab === 'images' && selectedImgId && (
                    <div className="flex-1 min-h-0 flex flex-col gap-2.5">
                      <div className="bg-zinc-950 rounded-xl overflow-hidden border border-zinc-800 flex items-center justify-center h-[240px] sm:h-[360px] lg:flex-1">
                        <img
                          src={`/api/file/${selectedImgId}`}
                          alt="Aperçu"
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      {modelDetails.images.length > 1 && (
                        <div className="flex gap-2 overflow-x-auto pb-1 shrink-0">
                          {modelDetails.images.map((img) => (
                            <img
                              key={img.id}
                              src={`/api/file/${img.id}?thumb=1`}
                              alt={img.name}
                              onClick={() => setSelectedImgId(img.id)}
                              className={`w-14 h-14 object-contain bg-zinc-950 rounded-lg cursor-pointer border-2 transition shrink-0 ${
                                selectedImgId === img.id
                                  ? 'border-emerald-400'
                                  : 'border-transparent opacity-60 hover:opacity-100'
                              }`}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {activeTab === '3d' && selectedStlId && (
                    <div className="flex-1 min-h-0">
                      <StlViewer fileId={selectedStlId} />
                    </div>
                  )}
                </div>

                {/* COLONNE DROITE SCROLLABLE */}
                <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-3">
                  <h3 className="text-sm font-semibold text-zinc-300 sticky top-0 bg-zinc-900 py-1 z-10">
                    Dossiers & fichiers ({modelDetails.totalStlCount})
                  </h3>

                  {modelDetails.folderTree.length === 0 ? (
                    <p className="text-xs text-zinc-500">
                      Aucun sous-dossier de fichiers trouvé dans ce modèle.
                    </p>
                  ) : (
                    <div className="space-y-2.5 pb-4">
                      {modelDetails.folderTree.map((node) => renderFolderNode(node, 0, []))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}