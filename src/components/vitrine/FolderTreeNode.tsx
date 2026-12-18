'use client';

import { memo } from 'react';
import type { BrowseEntry, DriveItem, FolderNode } from '@/lib/drive';
import type { CheckedItem, FavoriteItem } from '@/lib/userData';
import { formatDisplayDate, formatSize } from '@/types/vitrine';
import {
  ChevronRight,
  FolderOpen,
  Star,
  MessageSquare,
  Calendar,
  Loader2,
  Download,
  CheckCircle2,
  Circle,
  Eye,
  FileText,
} from 'lucide-react';

interface FolderTreeNodeProps {
  node: FolderNode;
  depth?: number;
  parentChainIds?: string[];
  selectedModel: BrowseEntry;
  openFolders: Record<string, boolean>;
  selectedImgId: string;
  selectedStlId: string;
  activeTab: '3d' | 'images';
  favoritesById: Map<string, FavoriteItem>;
  checkedMap: Record<string, CheckedItem>;
  checkedCountByFolderId: Map<string, number>;
  datePickerNodeId: string | null;
  selectedDateInput: string;
  checkCommentInput: string;
  favEditorTargetId: string | null;
  favCommentInput: string;
  downloadingFolderId: string | null;
  onToggleFolder: (folderId: string, folderImages?: DriveItem[]) => void;
  onPreviewFolderImage: (imgId: string) => void;
  onPreview3d: (fileId: string, fileType: 'stl' | 'lys') => void;
  onDownloadFolderFiles: (node: FolderNode) => void;
  onOpenFavoriteEditor: (targetId: string) => void;
  onFavCommentChange: (value: string) => void;
  onSaveFavorite: (baseItem: Omit<FavoriteItem, 'addedAt' | 'comment'>) => void;
  onRemoveFavorite: (targetId: string) => void;
  onCloseFavoriteEditor: () => void;
  onOpenCheckPicker: (node: FolderNode) => void;
  onSelectedDateChange: (value: string) => void;
  onCheckCommentChange: (value: string) => void;
  onSaveCheckDate: (node: FolderNode, parentChainIds: string[]) => void;
  onRemoveCheck: (nodeId: string) => void;
  onCloseCheckPicker: () => void;
}

const FolderTreeNode = memo(function FolderTreeNode({
  node,
  depth = 0,
  parentChainIds = [],
  selectedModel,
  openFolders,
  selectedImgId,
  selectedStlId,
  activeTab,
  favoritesById,
  checkedMap,
  checkedCountByFolderId,
  datePickerNodeId,
  selectedDateInput,
  checkCommentInput,
  favEditorTargetId,
  favCommentInput,
  downloadingFolderId,
  onToggleFolder,
  onPreviewFolderImage,
  onPreview3d,
  onDownloadFolderFiles,
  onOpenFavoriteEditor,
  onFavCommentChange,
  onSaveFavorite,
  onRemoveFavorite,
  onCloseFavoriteEditor,
  onOpenCheckPicker,
  onSelectedDateChange,
  onCheckCommentChange,
  onSaveCheckDate,
  onRemoveCheck,
  onCloseCheckPicker,
}: FolderTreeNodeProps) {
  const isOpen = !!openFolders[node.id];
  const nodeImages = node.images || [];
  const nodeSubFolders = node.subFolders || [];
  const favoriteInfo = favoritesById.get(node.id);
  const isFavorite = !!favoriteInfo;
  const checkedInfo = checkedMap[node.id];
  const subCheckedCount = checkedCountByFolderId.get(node.id) ?? 0;
  const isPickingDate = datePickerNodeId === node.id;
  const isEditingFavorite = favEditorTargetId === node.id;
  const isLeafFolder = nodeSubFolders.length === 0 && node.files.length > 0;

  const baseFavItem = {
    id: node.id,
    name: node.name,
    parentName: selectedModel.displayName || '',
    coverImageId: node.images?.[0]?.id || selectedModel.coverImageId,
  };

  return (
    <div
      className={`rounded-xl overflow-hidden border ${
        checkedInfo
          ? 'bg-emerald-950/20 border-emerald-800/60'
          : depth === 0
          ? 'bg-zinc-950/60 border-zinc-800'
          : 'bg-zinc-900/60 border-zinc-800/80'
      }`}
    >
      <div
        onClick={() => onToggleFolder(node.id, nodeImages)}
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
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenFavoriteEditor(node.id);
                  }}
                  title="Modifier le commentaire du favori"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-amber-300 hover:bg-amber-500/20 max-w-full"
                >
                  <Star className="w-2.5 h-2.5 fill-amber-400 shrink-0" />
                  <span className="truncate">{favoriteInfo.comment}</span>
                </span>
              )}
              {checkedInfo?.comment && (
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenCheckPicker(node);
                  }}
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
              onClick={(e) => {
                e.stopPropagation();
                onOpenCheckPicker(node);
              }}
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
                  loading="lazy"
                  decoding="async"
                  title={`Afficher ${img.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onPreviewFolderImage(img.id);
                  }}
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
              onClick={(e) => {
                e.stopPropagation();
                onDownloadFolderFiles(node);
              }}
              title={`Télécharger les ${node.files.length} fichiers de ce dossier`}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500 hover:text-zinc-950 text-emerald-300 border border-emerald-500/30 text-[11px] font-medium transition disabled:opacity-50"
            >
              {downloadingFolderId === node.id ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                Tout ({node.files.length})
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenFavoriteEditor(node.id);
            }}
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
            <Star
              className={`w-4 h-4 ${isFavorite ? 'fill-amber-400' : ''}`}
            />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenCheckPicker(node);
            }}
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
              onChange={(e) => onFavCommentChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  onSaveFavorite(baseFavItem);
                } else if (e.key === 'Escape') {
                  e.stopPropagation();
                  onCloseFavoriteEditor();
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
              onClick={() => onSaveFavorite(baseFavItem)}
              className="px-3 py-1 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold rounded-lg transition"
            >
              {isFavorite ? 'Enregistrer' : 'Ajouter aux favoris'}
            </button>
            {isFavorite && (
              <button
                type="button"
                onClick={() => onRemoveFavorite(node.id)}
                className="px-2.5 py-1 bg-red-500/15 hover:bg-red-500/25 text-red-300 rounded-lg transition"
              >
                Retirer
              </button>
            )}
            <button
              type="button"
              onClick={onCloseFavoriteEditor}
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
                onChange={(e) => onSelectedDateChange(e.target.value)}
                className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-zinc-100 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex items-center gap-2 flex-1 min-w-0">
              <MessageSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <input
                type="text"
                value={checkCommentInput}
                onChange={(e) => onCheckCommentChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    onSaveCheckDate(node, parentChainIds);
                  } else if (e.key === 'Escape') {
                    e.stopPropagation();
                    onCloseCheckPicker();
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
              onClick={() => onSaveCheckDate(node, parentChainIds)}
              className="px-3 py-1 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold rounded-lg transition"
            >
              Valider
            </button>
            {checkedInfo && (
              <button
                type="button"
                onClick={() => onRemoveCheck(node.id)}
                className="px-2.5 py-1 bg-red-500/15 hover:bg-red-500/25 text-red-300 rounded-lg transition"
              >
                Décocher
              </button>
            )}
            <button
              type="button"
              onClick={onCloseCheckPicker}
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
              {nodeSubFolders.map((subNode) => (
                <FolderTreeNode
                  key={subNode.id}
                  node={subNode}
                  depth={depth + 1}
                  parentChainIds={[...parentChainIds, node.id]}
                  selectedModel={selectedModel}
                  openFolders={openFolders}
                  selectedImgId={selectedImgId}
                  selectedStlId={selectedStlId}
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
                  onToggleFolder={onToggleFolder}
                  onPreviewFolderImage={onPreviewFolderImage}
                  onPreview3d={onPreview3d}
                  onDownloadFolderFiles={onDownloadFolderFiles}
                  onOpenFavoriteEditor={onOpenFavoriteEditor}
                  onFavCommentChange={onFavCommentChange}
                  onSaveFavorite={onSaveFavorite}
                  onRemoveFavorite={onRemoveFavorite}
                  onCloseFavoriteEditor={onCloseFavoriteEditor}
                  onOpenCheckPicker={onOpenCheckPicker}
                  onSelectedDateChange={onSelectedDateChange}
                  onCheckCommentChange={onCheckCommentChange}
                  onSaveCheckDate={onSaveCheckDate}
                  onRemoveCheck={onRemoveCheck}
                  onCloseCheckPicker={onCloseCheckPicker}
                />
              ))}
            </div>
          )}

          {node.files.length > 0 && (
            <div className="grid grid-cols-1 gap-2">
              {node.files.map((file) => {
                const isPdfFile =
                  file.isPdf || file.name.toLowerCase().endsWith('.pdf');
                const isLysFile =
                  Boolean(file.isLys) ||
                  file.name.toLowerCase().endsWith('.lys');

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
                          onClick={() => onPreview3d(file.id, 'stl')}
                          title="Afficher le STL en 3D"
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-zinc-800 hover:bg-sky-500 hover:text-zinc-950 text-zinc-200 rounded-lg text-xs font-medium transition"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          3D
                        </button>
                      )}
                      {isLysFile && (
                        <button
                          onClick={() => onPreview3d(file.id, 'lys')}
                          title="Aperçu Lychee (.lys) en 3D"
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-zinc-800 hover:bg-indigo-500 hover:text-zinc-950 text-indigo-300 rounded-lg text-xs font-medium transition"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          LYS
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
});

export default FolderTreeNode;
