'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  BrowseEntry,
  DriveItem,
  FolderNode,
  ModelDetails,
  ResolvedItemPath,
} from '@/lib/drive';
import type { CheckedItem, FavoriteItem } from '@/lib/userData';
import type { BreadcrumbItem } from '@/types/vitrine';
import { findFirst3dFile, getTodayISO } from '@/types/vitrine';
import StlViewer from '@/components/StlViewer';
import FolderTreeNode from './FolderTreeNode';
import {
  Box,
  Image as ImageIcon,
  X,
  Loader2,
  Star,
  MapPin,
  ChevronRight,
  Sparkles,
  Check,
} from 'lucide-react';

interface ModelDetailModalProps {
  selectedModel: BrowseEntry;
  modelDetails: ModelDetails | null;
  loadingDetails: boolean;
  breadcrumbs: BreadcrumbItem[];
  resolvedPath: ResolvedItemPath | null;
  favoritesById: Map<string, FavoriteItem>;
  customCovers: Record<string, string>;
  checkedMap: Record<string, CheckedItem>;
  checkedCountByFolderId: Map<string, number>;
  onClose: () => void;
  onLocateInTree: (itemId: string) => void;
  onJumpToBreadcrumb: (
    targetId: string,
    targetBreadcrumbs: BreadcrumbItem[]
  ) => void;
  onSaveFavorite: (
    baseItem: Omit<FavoriteItem, 'addedAt' | 'comment'>,
    comment?: string
  ) => Promise<void>;
  onRemoveFavorite: (targetId: string) => Promise<void>;
  onSaveCheckDate: (params: {
    id: string;
    name: string;
    date: string;
    ancestorIds: string[];
    comment?: string;
    modelId?: string;
  }) => Promise<void>;
  onRemoveCheck: (nodeId: string) => Promise<void>;
  onSetCustomCover: (folderId: string, imageId: string) => Promise<void>;
  onRemoveCustomCover: (folderId: string) => Promise<void>;
  onPreloadImage: (imgId: string, thumb?: boolean) => void;
}

export default function ModelDetailModal({
  selectedModel,
  modelDetails,
  loadingDetails,
  breadcrumbs,
  resolvedPath,
  favoritesById,
  customCovers,
  checkedMap,
  checkedCountByFolderId,
  onClose,
  onLocateInTree,
  onJumpToBreadcrumb,
  onSaveFavorite,
  onRemoveFavorite,
  onSaveCheckDate,
  onRemoveCheck,
  onSetCustomCover,
  onRemoveCustomCover,
  onPreloadImage,
}: ModelDetailModalProps) {
  const [activeTab, setActiveTab] = useState<'3d' | 'images'>('images');
  const [selected3dId, setSelected3dId] = useState<string>('');
  const [selected3dType, setSelected3dType] = useState<'stl' | 'lys'>('stl');
  const [selectedImgId, setSelectedImgId] = useState<string>(
    selectedModel.coverImageId || ''
  );
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});

  // Éditeur Check (date + commentaire)
  const [datePickerNodeId, setDatePickerNodeId] = useState<string | null>(null);
  const [selectedDateInput, setSelectedDateInput] = useState<string>('');
  const [checkCommentInput, setCheckCommentInput] = useState<string>('');

  // Éditeur Favori (commentaire sur sous-dossier ou modèle principal)
  const [favEditorTargetId, setFavEditorTargetId] = useState<string | null>(
    null
  );
  const [favCommentInput, setFavCommentInput] = useState<string>('');

  // Téléchargement en lot d'un sous-dossier terminal
  const [downloadingFolderId, setDownloadingFolderId] = useState<string | null>(
    null
  );

  // Synchronisation initiale quand les détails du modèle arrivent
  useEffect(() => {
    if (!modelDetails) return;

    const first3d = findFirst3dFile(modelDetails.folderTree || []);
    if (first3d) {
      setSelected3dId(first3d.id);
      setSelected3dType(
        first3d.isLys || first3d.name.toLowerCase().endsWith('.lys')
          ? 'lys'
          : 'stl'
      );
    } else {
      setSelected3dId('');
    }

    if (modelDetails.images.length > 0) {
      setActiveTab('images');
      setSelectedImgId(modelDetails.images[0].id);
    } else if (first3d) {
      setActiveTab('3d');
    }
  }, [modelDetails]);

  // Préchargement silencieux des photos adjacentes (suivante / précédente)
  useEffect(() => {
    if (!modelDetails || modelDetails.images.length <= 1 || !selectedImgId) {
      return;
    }
    const idx = modelDetails.images.findIndex((i) => i.id === selectedImgId);
    if (idx === -1) return;

    const next = modelDetails.images[(idx + 1) % modelDetails.images.length];
    const prev =
      modelDetails.images[
        (idx - 1 + modelDetails.images.length) % modelDetails.images.length
      ];
    if (next) onPreloadImage(next.id, false);
    if (prev && prev.id !== next?.id) onPreloadImage(prev.id, false);
  }, [modelDetails, selectedImgId, onPreloadImage]);

  // Raccourcis clavier : Échap (fermer), Flèches Gauche/Droite (galerie photos)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (e.key === 'Escape') {
        if (favEditorTargetId) {
          setFavEditorTargetId(null);
        } else if (datePickerNodeId) {
          setDatePickerNodeId(null);
        } else {
          onClose();
        }
        return;
      }

      if (
        isTyping ||
        activeTab !== 'images' ||
        !modelDetails ||
        modelDetails.images.length <= 1
      ) {
        return;
      }

      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const idx = modelDetails.images.findIndex((i) => i.id === selectedImgId);
        if (idx === -1) return;
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        const nextIdx =
          (idx + delta + modelDetails.images.length) %
          modelDetails.images.length;
        setSelectedImgId(modelDetails.images[nextIdx].id);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeTab,
    datePickerNodeId,
    favEditorTargetId,
    modelDetails,
    onClose,
    selectedImgId,
  ]);

  const handleToggleFolder = useCallback(
    (folderId: string, folderImages?: DriveItem[]) => {
      setOpenFolders((prev) => {
        const willOpen = !prev[folderId];
        if (willOpen && folderImages && folderImages.length > 0) {
          setSelectedImgId(folderImages[0].id);
          setActiveTab('images');
        }
        return {
          ...prev,
          [folderId]: willOpen,
        };
      });
    },
    []
  );

  const handlePreviewFolderImage = useCallback((imgId: string) => {
    setSelectedImgId(imgId);
    setActiveTab('images');
  }, []);

  const handlePreview3d = useCallback(
    (fileId: string, fileType: 'stl' | 'lys') => {
      setSelected3dId(fileId);
      setSelected3dType(fileType);
      setActiveTab('3d');
    },
    []
  );

  const handleOpenFavoriteEditor = useCallback(
    (targetId: string) => {
      setDatePickerNodeId(null);
      setFavEditorTargetId((prev) => {
        if (prev === targetId) return null;
        const existing = favoritesById.get(targetId);
        setFavCommentInput(existing?.comment || '');
        return targetId;
      });
    },
    [favoritesById]
  );

  const handleSaveFavorite = useCallback(
    (baseItem: Omit<FavoriteItem, 'addedAt' | 'comment'>) => {
      const comment = favCommentInput;
      setFavEditorTargetId(null);
      void onSaveFavorite(baseItem, comment);
    },
    [favCommentInput, onSaveFavorite]
  );

  const handleRemoveFavorite = useCallback(
    (targetId: string) => {
      setFavEditorTargetId(null);
      void onRemoveFavorite(targetId);
    },
    [onRemoveFavorite]
  );

  const handleOpenCheckPicker = useCallback(
    (node: FolderNode) => {
      setFavEditorTargetId(null);
      setDatePickerNodeId((prev) => {
        if (prev === node.id) return null;
        const existing = checkedMap[node.id];
        setSelectedDateInput(existing?.date || getTodayISO());
        setCheckCommentInput(existing?.comment || '');
        return node.id;
      });
    },
    [checkedMap]
  );

  const handleSaveCheckDate = useCallback(
    (node: FolderNode, parentChainIds: string[]) => {
      const realPathIds = resolvedPath?.pathIds || [];
      const ancestorIds = Array.from(
        new Set([
          ...breadcrumbs
            .map((b) => b.id)
            .filter(
              (id) => id !== 'root' && id !== 'favorites' && id !== 'history'
            ),
          ...realPathIds,
          selectedModel.id,
          ...parentChainIds,
          node.id,
        ])
      );
      const date = selectedDateInput || getTodayISO();
      const comment = checkCommentInput;
      setDatePickerNodeId(null);
      void onSaveCheckDate({
        id: node.id,
        name: node.name,
        date,
        ancestorIds,
        comment,
        modelId: selectedModel.id,
      });
    },
    [
      breadcrumbs,
      checkCommentInput,
      onSaveCheckDate,
      resolvedPath?.pathIds,
      selectedDateInput,
      selectedModel.id,
    ]
  );

  const handleRemoveCheck = useCallback(
    (nodeId: string) => {
      setDatePickerNodeId(null);
      void onRemoveCheck(nodeId);
    },
    [onRemoveCheck]
  );

  const handleDownloadFolderFiles = useCallback(
    async (node: FolderNode) => {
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
    },
    [downloadingFolderId]
  );

  const selectedModelFavoriteInfo = favoritesById.get(selectedModel.id);
  const isSelectedModelFavorite = !!selectedModelFavoriteInfo;
  const isEditingSelectedModelFav = favEditorTargetId === selectedModel.id;

  const modelBaseFavItem = {
    id: selectedModel.id,
    name: selectedModel.displayName,
    parentName: '',
    coverImageId: modelDetails?.images?.[0]?.id || selectedModel.coverImageId,
  };

  // Chemin réel cliquable (priorité au chemin résolu complet même si ouvert depuis Favoris/Historique)
  const displayBreadcrumbs: BreadcrumbItem[] =
    resolvedPath && resolvedPath.browseBreadcrumbs.length > 0
      ? resolvedPath.browseBreadcrumbs
      : breadcrumbs;

  const parentCategoryCrumb = (() => {
    for (let i = displayBreadcrumbs.length - 1; i >= 0; i--) {
      const c = displayBreadcrumbs[i];
      if (c.id !== 'root' && c.id !== 'favorites' && c.id !== 'history') {
        return c;
      }
    }
    return null;
  })();

  const isCurrentModelCover =
    Boolean(selectedImgId) && customCovers[selectedModel.id] === selectedImgId;
  const isCurrentParentCover =
    Boolean(selectedImgId && parentCategoryCrumb) &&
    customCovers[parentCategoryCrumb!.id] === selectedImgId;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-zinc-900 border border-zinc-700 rounded-2xl w-[96vw] h-[94vh] flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="flex flex-col border-b border-zinc-800 shrink-0">
          <div className="flex items-start justify-between gap-4 px-6 py-4">
            <div className="min-w-0 flex items-center gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1 text-xs font-medium text-sky-400">
                  {displayBreadcrumbs.map((crumb, idx) => (
                    <span
                      key={`${crumb.id}-${idx}`}
                      className="inline-flex items-center gap-1"
                    >
                      {idx > 0 && (
                        <ChevronRight className="w-3 h-3 text-zinc-600" />
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onJumpToBreadcrumb(
                            crumb.id,
                            displayBreadcrumbs.slice(0, idx + 1)
                          )
                        }
                        className="hover:underline hover:text-sky-300 transition"
                      >
                        {crumb.label}
                      </button>
                    </span>
                  ))}
                </div>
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
                    onClick={() => handleOpenFavoriteEditor(selectedModel.id)}
                    className="text-xs text-amber-300 mt-1 cursor-pointer hover:underline"
                  >
                    ★ {selectedModelFavoriteInfo.comment}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleOpenFavoriteEditor(selectedModel.id)}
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

              <button
                type="button"
                onClick={() => onLocateInTree(selectedModel.id)}
                title="Localiser ce modèle dans l'arborescence de la vitrine"
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500 hover:text-zinc-950 text-sky-300 border border-sky-500/30 text-xs font-medium transition shrink-0"
              >
                <MapPin className="w-4 h-4" />
                <span className="hidden sm:inline">Localiser</span>
              </button>
            </div>

            <button
              onClick={onClose}
              title="Fermer (Échap)"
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
                      handleSaveFavorite(modelBaseFavItem);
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
                  onClick={() => handleSaveFavorite(modelBaseFavItem)}
                  className="px-3 py-1 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold rounded-lg transition"
                >
                  {isSelectedModelFavorite
                    ? 'Enregistrer'
                    : 'Ajouter aux favoris'}
                </button>
                {isSelectedModelFavorite && (
                  <button
                    type="button"
                    onClick={() => handleRemoveFavorite(selectedModel.id)}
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
            <span className="text-sm">
              Chargement de l&apos;arborescence et des fichiers...
            </span>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
            {/* COLONNE GAUCHE FIXE */}
            <div className="lg:w-[54%] p-4 sm:p-6 border-b lg:border-b-0 lg:border-r border-zinc-800 flex flex-col gap-3 shrink-0 bg-zinc-900/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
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
                  {selected3dId && (
                    <button
                      onClick={() => setActiveTab('3d')}
                      className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition ${
                        activeTab === '3d'
                          ? 'bg-sky-500 text-zinc-950'
                          : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                      }`}
                    >
                      <Box className="w-4 h-4" />
                      Visionneuse 3D ({selected3dType.toUpperCase()})
                    </button>
                  )}
                </div>

                {activeTab === 'images' && selectedImgId && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        isCurrentModelCover
                          ? void onRemoveCustomCover(selectedModel.id)
                          : void onSetCustomCover(
                              selectedModel.id,
                              selectedImgId
                            )
                      }
                      title={
                        isCurrentModelCover
                          ? 'Miniature personnalisée active — cliquer pour réinitialiser'
                          : 'Utiliser cette photo comme miniature de ce modèle'
                      }
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition ${
                        isCurrentModelCover
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30'
                          : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200'
                      }`}
                    >
                      {isCurrentModelCover ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      {isCurrentModelCover
                        ? 'Miniature du modèle'
                        : 'Définir miniature'}
                    </button>

                    {parentCategoryCrumb && (
                      <button
                        type="button"
                        onClick={() =>
                          isCurrentParentCover
                            ? void onRemoveCustomCover(parentCategoryCrumb.id)
                            : void onSetCustomCover(
                                parentCategoryCrumb.id,
                                selectedImgId
                              )
                        }
                        title={
                          isCurrentParentCover
                            ? `Miniature active pour « ${parentCategoryCrumb.label} » — cliquer pour réinitialiser`
                            : `Utiliser cette photo comme miniature de la rubrique « ${parentCategoryCrumb.label} »`
                        }
                        className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition max-w-[200px] ${
                          isCurrentParentCover
                            ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                            : 'bg-zinc-800/80 hover:bg-zinc-700 border-zinc-700 text-zinc-300'
                        }`}
                      >
                        {isCurrentParentCover ? (
                          <Check className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ImageIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        )}
                        <span className="truncate">
                          Rubrique « {parentCategoryCrumb.label} »
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {activeTab === 'images' && selectedImgId && (
                <div className="flex-1 min-h-0 flex flex-col gap-2.5">
                  <div className="bg-zinc-950 rounded-xl overflow-hidden border border-zinc-800 flex items-center justify-center h-[240px] sm:h-[360px] lg:flex-1">
                    <img
                      src={`/api/file/${selectedImgId}`}
                      alt="Aperçu"
                      decoding="async"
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
                          loading="lazy"
                          decoding="async"
                          onMouseEnter={() => onPreloadImage(img.id, false)}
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

              {activeTab === '3d' && selected3dId && (
                <div className="flex-1 min-h-0">
                  <StlViewer
                    fileId={selected3dId}
                    fileType={selected3dType}
                  />
                </div>
              )}
            </div>

            {/* COLONNE DROITE SCROLLABLE */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-3">
              <h3 className="text-sm font-semibold text-zinc-300 sticky top-0 bg-zinc-900 py-1 z-10">
                Dossiers &amp; fichiers ({modelDetails.totalStlCount} STL)
              </h3>

              {modelDetails.folderTree.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  Aucun sous-dossier de fichiers trouvé dans ce modèle.
                </p>
              ) : (
                <div className="space-y-2.5 pb-4">
                  {modelDetails.folderTree.map((node) => (
                    <FolderTreeNode
                      key={node.id}
                      node={node}
                      depth={0}
                      parentChainIds={[]}
                      selectedModel={selectedModel}
                      openFolders={openFolders}
                      selectedImgId={selectedImgId}
                      selectedStlId={selected3dId}
                      activeTab={activeTab}
                      favoritesById={favoritesById}
                      checkedMap={checkedMap}
                      checkedCountByFolderId={checkedCountByFolderId}
                      datePickerNodeId={datePickerNodeId}
                      selectedDateInput={selectedDateInput}
                      checkCommentInput={checkCommentInput}
                      favEditorTargetId={favEditorTargetId}
                      favCommentInput={favCommentInput}
                      downloadingFolderId={downloadingFolderId}
                      onToggleFolder={handleToggleFolder}
                      onPreviewFolderImage={handlePreviewFolderImage}
                      onPreview3d={handlePreview3d}
                      onDownloadFolderFiles={handleDownloadFolderFiles}
                      onOpenFavoriteEditor={handleOpenFavoriteEditor}
                      onFavCommentChange={setFavCommentInput}
                      onSaveFavorite={handleSaveFavorite}
                      onRemoveFavorite={handleRemoveFavorite}
                      onCloseFavoriteEditor={() => setFavEditorTargetId(null)}
                      onOpenCheckPicker={handleOpenCheckPicker}
                      onSelectedDateChange={setSelectedDateInput}
                      onCheckCommentChange={setCheckCommentInput}
                      onSaveCheckDate={handleSaveCheckDate}
                      onRemoveCheck={handleRemoveCheck}
                      onCloseCheckPicker={() => setDatePickerNodeId(null)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
