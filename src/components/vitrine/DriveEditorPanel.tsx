'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { DriveEditorNode } from '@/app/api/drive-edit/route';
import { formatSize } from '@/types/vitrine';
import {
  Box,
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  File,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  Pencil,
  RefreshCw,
  Scissors,
  Trash2,
  X,
  AlertTriangle,
} from 'lucide-react';

const CATEGORY_REGEX = /^\d+\s*\.\s*/;

interface DriveEditorPanelProps {
  onClose: () => void;
  onSyncVitrine: () => void;
}

interface ClipboardState {
  mode: 'copy' | 'cut';
  items: DriveEditorNode[];
}

interface ContextMenuState {
  x: number;
  y: number;
  node: DriveEditorNode | null; // null = racine / zone vide
}

export default function DriveEditorPanel({
  onClose,
  onSyncVitrine,
}: DriveEditorPanelProps) {
  const [rootDriveId, setRootDriveId] = useState<string>('');
  const [childrenByParent, setChildrenByParent] = useState<
    Record<string, DriveEditorNode[]>
  >({});
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [loadingFolders, setLoadingFolders] = useState<Record<string, boolean>>(
    {}
  );

  // Sélection multiple
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);

  // Presse-papiers (Copier fichiers / Couper fichiers & dossiers)
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);

  // Menu contextuel clic droit
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  // Renommage inline
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState<string>('');

  // Création de dossier inline
  const [creatingInParentId, setCreatingInParentId] = useState<string | null>(
    null
  );
  const [newFolderName, setNewFolderName] = useState<string>('');

  // Glisser-déposer
  const [draggedItems, setDraggedItems] = useState<DriveEditorNode[]>([]);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [dragIsCopy, setDragIsCopy] = useState<boolean>(false);

  // États feedback
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(msg);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const loadFolder = useCallback(async (folderId: string) => {
    const key = folderId || 'root';
    setLoadingFolders((prev) => ({ ...prev, [key]: true }));
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/drive-edit?folderId=${encodeURIComponent(key)}`
      );
      if (!res.ok) {
        const txt = await res.text();
        setErrorMsg(txt || 'Erreur lecture Google Drive');
        return null;
      }
      const data = (await res.json()) as {
        folderId: string;
        rootId: string;
        items: DriveEditorNode[];
      };
      setRootDriveId(data.rootId);
      setChildrenByParent((prev) => ({
        ...prev,
        [data.folderId]: data.items,
      }));
      return data;
    } catch {
      setErrorMsg('Impossible de joindre le serveur local.');
      return null;
    } finally {
      setLoadingFolders((prev) => ({ ...prev, [key]: false }));
    }
  }, []);

  // Chargement initial de la racine Drive
  useEffect(() => {
    void loadFolder('root');
  }, [loadFolder]);

  // Fermer le menu contextuel sur clic extérieur ou Échap
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  // Index rapide de tous les nœuds chargés
  const nodeById = useMemo(() => {
    const map = new Map<string, DriveEditorNode>();
    for (const list of Object.values(childrenByParent)) {
      for (const item of list) {
        map.set(item.id, item);
      }
    }
    return map;
  }, [childrenByParent]);

  // Liste aplatie des nœuds visibles (pour Shift+Clic)
  const visibleNodes = useMemo(() => {
    const list: Array<{ node: DriveEditorNode; depth: number }> = [];
    if (!rootDriveId) return list;

    const walk = (parentId: string, depth: number) => {
      const children = childrenByParent[parentId] || [];
      for (const child of children) {
        list.push({ node: child, depth });
        if (child.isFolder && expandedIds[child.id]) {
          walk(child.id, depth + 1);
        }
      }
    };
    walk(rootDriveId, 0);
    return list;
  }, [childrenByParent, expandedIds, rootDriveId]);

  const isDescendant = useCallback(
    (candidateTargetId: string, potentialAncestorId: string): boolean => {
      if (candidateTargetId === potentialAncestorId) return true;
      let cursor = nodeById.get(candidateTargetId);
      let guard = 0;
      while (cursor && guard < 30) {
        if (cursor.parentId === potentialAncestorId) return true;
        if (cursor.parentId === rootDriveId) return false;
        cursor = nodeById.get(cursor.parentId);
        guard += 1;
      }
      return false;
    },
    [nodeById, rootDriveId]
  );

  const toggleExpand = useCallback(
    async (folder: DriveEditorNode) => {
      if (!folder.isFolder) return;
      const willOpen = !expandedIds[folder.id];
      setExpandedIds((prev) => ({ ...prev, [folder.id]: willOpen }));
      if (willOpen && !childrenByParent[folder.id]) {
        await loadFolder(folder.id);
      }
    },
    [childrenByParent, expandedIds, loadFolder]
  );

  const refreshExpandedTree = useCallback(async () => {
    if (!rootDriveId) {
      await loadFolder('root');
      return;
    }
    const foldersToReload = [
      rootDriveId,
      ...Object.keys(expandedIds).filter((id) => expandedIds[id]),
    ];
    await Promise.all(foldersToReload.map((id) => loadFolder(id)));
    showToast('Arborescence Drive actualisée');
  }, [expandedIds, loadFolder, rootDriveId, showToast]);

  const handleRowClick = useCallback(
    (e: React.MouseEvent, node: DriveEditorNode) => {
      e.stopPropagation();
      setContextMenu(null);

      if (e.shiftKey && lastSelectedId) {
        const idxA = visibleNodes.findIndex((v) => v.node.id === lastSelectedId);
        const idxB = visibleNodes.findIndex((v) => v.node.id === node.id);
        if (idxA !== -1 && idxB !== -1) {
          const [start, end] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
          const next = new Set(e.ctrlKey || e.metaKey ? selectedIds : []);
          for (let i = start; i <= end; i++) {
            next.add(visibleNodes[i].node.id);
          }
          setSelectedIds(next);
          return;
        }
      }

      if (e.ctrlKey || e.metaKey) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(node.id)) next.delete(node.id);
          else next.add(node.id);
          return next;
        });
        setLastSelectedId(node.id);
        return;
      }

      setSelectedIds(new Set([node.id]));
      setLastSelectedId(node.id);
    },
    [lastSelectedId, selectedIds, visibleNodes]
  );

  const getSelectedNodes = useCallback((): DriveEditorNode[] => {
    const res: DriveEditorNode[] = [];
    selectedIds.forEach((id) => {
      const n = nodeById.get(id);
      if (n) res.push(n);
    });
    return res;
  }, [nodeById, selectedIds]);

  // --- Opérations Drive ---

  const executeMove = useCallback(
    async (items: DriveEditorNode[], targetFolderId: string) => {
      const validItems = items.filter((item) => {
        if (item.id === targetFolderId) return false;
        if (item.parentId === targetFolderId) return false;
        if (item.isFolder && isDescendant(targetFolderId, item.id)) {
          return false;
        }
        return true;
      });
      if (validItems.length === 0) return;

      setBusyMessage(
        `Déplacement de ${validItems.length} élément(s)...`
      );
      setErrorMsg(null);
      try {
        const res = await fetch('/api/drive-edit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'move',
            items: validItems.map((i) => ({
              id: i.id,
              oldParentId: i.parentId,
            })),
            targetParentId: targetFolderId,
          }),
        });
        if (!res.ok) {
          setErrorMsg(await res.text());
          return;
        }

        const affectedParents = new Set<string>([
          targetFolderId,
          ...validItems.map((i) => i.parentId),
        ]);
        await Promise.all(
          Array.from(affectedParents).map((pid) => loadFolder(pid))
        );
        setExpandedIds((prev) => ({ ...prev, [targetFolderId]: true }));
        setSelectedIds(new Set());
        setHasUnsyncedChanges(true);
        showToast(`${validItems.length} élément(s) déplacé(s)`);
      } finally {
        setBusyMessage(null);
      }
    },
    [isDescendant, loadFolder, showToast]
  );

  const executeCopyFiles = useCallback(
    async (items: DriveEditorNode[], targetFolderId: string) => {
      const filesOnly = items.filter((i) => !i.isFolder);
      if (filesOnly.length === 0) {
        setErrorMsg(
          'Seule la copie de fichiers est activée (pour les dossiers, utilise le déplacement).'
        );
        return;
      }

      setBusyMessage(`Copie de ${filesOnly.length} fichier(s)...`);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/drive-edit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'copyFiles',
            fileIds: filesOnly.map((f) => f.id),
            targetParentId: targetFolderId,
          }),
        });
        if (!res.ok) {
          setErrorMsg(await res.text());
          return;
        }
        await loadFolder(targetFolderId);
        setExpandedIds((prev) => ({ ...prev, [targetFolderId]: true }));
        setHasUnsyncedChanges(true);
        showToast(`${filesOnly.length} fichier(s) copié(s)`);
      } finally {
        setBusyMessage(null);
      }
    },
    [loadFolder, showToast]
  );

  const executeRename = useCallback(
    async (node: DriveEditorNode, nextName: string) => {
      const cleaned = nextName.trim();
      setRenamingId(null);
      if (!cleaned || cleaned === node.name) return;

      setBusyMessage(`Renommage en « ${cleaned} »...`);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/drive-edit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'rename',
            fileId: node.id,
            newName: cleaned,
          }),
        });
        if (!res.ok) {
          setErrorMsg(await res.text());
          return;
        }
        await loadFolder(node.parentId);
        setHasUnsyncedChanges(true);
        showToast(`Renommé en « ${cleaned} »`);
      } finally {
        setBusyMessage(null);
      }
    },
    [loadFolder, showToast]
  );

  const executeCreateFolder = useCallback(
    async (parentId: string, name: string) => {
      const cleaned = name.trim();
      setCreatingInParentId(null);
      setNewFolderName('');
      if (!cleaned) return;

      setBusyMessage(`Création du dossier « ${cleaned} »...`);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/drive-edit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'createFolder',
            parentId,
            name: cleaned,
          }),
        });
        if (!res.ok) {
          setErrorMsg(await res.text());
          return;
        }
        await loadFolder(parentId);
        setExpandedIds((prev) => ({ ...prev, [parentId]: true }));
        setHasUnsyncedChanges(true);
        showToast(`Dossier « ${cleaned} » créé`);
      } finally {
        setBusyMessage(null);
      }
    },
    [loadFolder, showToast]
  );

  const executeTrash = useCallback(
    async (items: DriveEditorNode[]) => {
      if (items.length === 0) return;
      const label =
        items.length === 1
          ? `« ${items[0].name} »`
          : `ces ${items.length} éléments`;
      const confirmed = window.confirm(
        `Mettre ${label} à la corbeille Google Drive ?\n(Récupérable depuis la corbeille Google Drive)`
      );
      if (!confirmed) return;

      setBusyMessage(`Mise à la corbeille (${items.length})...`);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/drive-edit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'trash',
            fileIds: items.map((i) => i.id),
          }),
        });
        if (!res.ok) {
          setErrorMsg(await res.text());
          return;
        }
        const affectedParents = new Set(items.map((i) => i.parentId));
        await Promise.all(
          Array.from(affectedParents).map((pid) => loadFolder(pid))
        );
        setSelectedIds(new Set());
        setHasUnsyncedChanges(true);
        showToast(`${items.length} élément(s) envoyé(s) à la corbeille`);
      } finally {
        setBusyMessage(null);
      }
    },
    [loadFolder, showToast]
  );

  // --- Drag & Drop ---

  const handleDragStart = (e: React.DragEvent, node: DriveEditorNode) => {
    const itemsToDrag = selectedIds.has(node.id)
      ? getSelectedNodes()
      : [node];
    setDraggedItems(itemsToDrag);
    e.dataTransfer.effectAllowed = itemsToDrag.every((i) => !i.isFolder)
      ? 'copyMove'
      : 'move';
    e.dataTransfer.setData('text/plain', itemsToDrag.map((i) => i.id).join(','));
  };

  const handleDragOverFolder = (e: React.DragEvent, targetFolderId: string) => {
    if (draggedItems.length === 0) return;
    const canCopy = draggedItems.every((i) => !i.isFolder) && e.ctrlKey;
    const invalid =
      !canCopy &&
      draggedItems.some(
        (item) =>
          item.id === targetFolderId ||
          (item.isFolder && isDescendant(targetFolderId, item.id))
      );
    if (invalid) return;

    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = canCopy ? 'copy' : 'move';
    setDragOverFolderId(targetFolderId);
    setDragIsCopy(canCopy);
  };

  const handleDropOnFolder = async (
    e: React.DragEvent,
    targetFolderId: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const items = draggedItems;
    const isCopy = items.every((i) => !i.isFolder) && e.ctrlKey;
    setDraggedItems([]);
    setDragOverFolderId(null);
    setDragIsCopy(false);

    if (items.length === 0) return;
    if (isCopy) {
      await executeCopyFiles(items, targetFolderId);
    } else {
      await executeMove(items, targetFolderId);
    }
  };

  const handleDragEnd = () => {
    setDraggedItems([]);
    setDragOverFolderId(null);
    setDragIsCopy(false);
  };

  // --- Menu contextuel clic droit ---

  const handleContextMenu = (
    e: React.MouseEvent,
    node: DriveEditorNode | null
  ) => {
    e.preventDefault();
    e.stopPropagation();

    if (node && !selectedIds.has(node.id)) {
      setSelectedIds(new Set([node.id]));
      setLastSelectedId(node.id);
    }

    // Garder le menu dans la fenêtre
    const menuWidth = 230;
    const menuHeight = 250;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y), node });
  };

  const openInlineCreateFolder = (parentId: string) => {
    setContextMenu(null);
    setRenamingId(null);
    setCreatingInParentId(parentId);
    setNewFolderName('');
    setExpandedIds((prev) => ({ ...prev, [parentId]: true }));
    if (!childrenByParent[parentId]) {
      void loadFolder(parentId);
    }
  };

  const openInlineRename = (node: DriveEditorNode) => {
    setContextMenu(null);
    setCreatingInParentId(null);
    setRenamingId(node.id);
    setRenameInput(node.name);
  };

  const selectedNodes = getSelectedNodes();
  const selectedFilesOnly = selectedNodes.filter((n) => !n.isFolder);

  const renderIcon = (node: DriveEditorNode, isOpen: boolean) => {
    if (node.isFolder) {
      const isCat = CATEGORY_REGEX.test(node.name);
      return isOpen ? (
        <FolderOpen
          className={`w-4 h-4 shrink-0 ${
            isCat ? 'text-amber-400' : 'text-sky-400'
          }`}
        />
      ) : (
        <Folder
          className={`w-4 h-4 shrink-0 ${
            isCat ? 'text-amber-400' : 'text-sky-400'
          }`}
        />
      );
    }
    if (node.isImage) {
      return (
        <img
          src={`/api/file/${node.id}?thumb=1`}
          alt=""
          loading="lazy"
          decoding="async"
          className="w-5 h-5 object-contain rounded bg-zinc-950 border border-zinc-800 shrink-0"
        />
      );
    }
    if (node.isStl) {
      return <Box className="w-4 h-4 text-cyan-400 shrink-0" />;
    }
    if (node.isLys) {
      return <Box className="w-4 h-4 text-indigo-400 shrink-0" />;
    }
    if (node.isPdf) {
      return <FileText className="w-4 h-4 text-rose-400 shrink-0" />;
    }
    return <File className="w-4 h-4 text-zinc-500 shrink-0" />;
  };

  const renderTreeNodes = (parentId: string, depth: number) => {
    const items = childrenByParent[parentId] || [];
    const isCreatingHere = creatingInParentId === parentId;

    return (
      <>
        {isCreatingHere && (
          <div
            style={{ paddingLeft: `${depth * 18 + 10}px` }}
            className="flex items-center gap-1.5 py-1.5 pr-2 bg-sky-500/10 border-y border-sky-500/30"
          >
            <FolderPlus className="w-4 h-4 text-sky-400 shrink-0" />
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  void executeCreateFolder(parentId, newFolderName);
                } else if (e.key === 'Escape') {
                  setCreatingInParentId(null);
                }
              }}
              placeholder="Nom du nouveau dossier..."
              className="flex-1 min-w-0 bg-zinc-950 border border-sky-500 rounded-md px-2 py-0.5 text-xs text-zinc-100 focus:outline-none"
              autoFocus
            />
            <button
              type="button"
              onClick={() => void executeCreateFolder(parentId, newFolderName)}
              className="p-1 bg-sky-500 text-zinc-950 rounded-md"
              title="Créer"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCreatingInParentId(null)}
              className="p-1 text-zinc-400 hover:text-zinc-200"
              title="Annuler"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {items.map((node) => {
          const isOpen = !!expandedIds[node.id];
          const isLoading = !!loadingFolders[node.id];
          const isSelected = selectedIds.has(node.id);
          const isDropTarget = node.isFolder && dragOverFolderId === node.id;
          const isRenaming = renamingId === node.id;
          const isCut =
            clipboard?.mode === 'cut' &&
            clipboard.items.some((c) => c.id === node.id);

          return (
            <div key={node.id}>
              <div
                draggable={!isRenaming}
                onDragStart={(e) => handleDragStart(e, node)}
                onDragOver={
                  node.isFolder
                    ? (e) => handleDragOverFolder(e, node.id)
                    : undefined
                }
                onDragLeave={() => {
                  if (dragOverFolderId === node.id) setDragOverFolderId(null);
                }}
                onDrop={
                  node.isFolder
                    ? (e) => void handleDropOnFolder(e, node.id)
                    : undefined
                }
                onDragEnd={handleDragEnd}
                onClick={(e) => handleRowClick(e, node)}
                onDoubleClick={() => {
                  if (node.isFolder) void toggleExpand(node);
                }}
                onContextMenu={(e) => handleContextMenu(e, node)}
                style={{ paddingLeft: `${depth * 18 + 8}px` }}
                className={`group flex items-center gap-1.5 py-1.5 pr-2.5 text-xs select-none cursor-pointer border-l-2 transition ${
                  isDropTarget
                    ? dragIsCopy
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                      : 'bg-sky-500/25 border-sky-400 text-sky-100'
                    : isSelected
                    ? 'bg-sky-500/15 border-sky-400 text-zinc-100'
                    : 'border-transparent hover:bg-zinc-800/60 text-zinc-300'
                } ${isCut ? 'opacity-50' : ''}`}
              >
                {/* Flèche déplier/plier */}
                {node.isFolder ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void toggleExpand(node);
                    }}
                    className="p-0.5 rounded hover:bg-zinc-700/70 text-zinc-400 shrink-0"
                  >
                    {isLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                    ) : (
                      <ChevronRight
                        className={`w-3.5 h-3.5 transition-transform duration-150 ${
                          isOpen ? 'rotate-90' : ''
                        }`}
                      />
                    )}
                  </button>
                ) : (
                  <span className="w-4 shrink-0" />
                )}

                {renderIcon(node, isOpen)}

                {isRenaming ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-1 flex-1 min-w-0"
                  >
                    <input
                      type="text"
                      value={renameInput}
                      onChange={(e) => setRenameInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          void executeRename(node, renameInput);
                        } else if (e.key === 'Escape') {
                          setRenamingId(null);
                        }
                      }}
                      className="flex-1 min-w-0 bg-zinc-950 border border-sky-500 rounded px-1.5 py-0.5 text-xs text-zinc-100 focus:outline-none"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => void executeRename(node, renameInput)}
                      className="p-0.5 bg-sky-500 text-zinc-950 rounded"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingId(null)}
                      className="p-0.5 text-zinc-400 hover:text-zinc-200"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="truncate flex-1">{node.name}</span>

                    {isDropTarget && (
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                          dragIsCopy
                            ? 'bg-emerald-500 text-zinc-950'
                            : 'bg-sky-500 text-zinc-950'
                        }`}
                      >
                        {dragIsCopy ? 'Copier ici' : 'Déplacer ici'}
                      </span>
                    )}

                    {!node.isFolder && node.size && !isDropTarget && (
                      <span className="text-[10px] text-zinc-500 shrink-0 font-mono">
                        {formatSize(node.size)}
                      </span>
                    )}
                  </>
                )}
              </div>

              {node.isFolder && isOpen && (
                <div>
                  {childrenByParent[node.id]?.length === 0 &&
                  !loadingFolders[node.id] &&
                  creatingInParentId !== node.id ? (
                    <div
                      style={{ paddingLeft: `${(depth + 1) * 18 + 26}px` }}
                      className="py-1 text-[11px] italic text-zinc-600"
                    >
                      Dossier vide
                    </div>
                  ) : (
                    renderTreeNodes(node.id, depth + 1)
                  )}
                </div>
              )}
            </div>
          );
        })}
      </>
    );
  };

  const contextTargetNodes =
    contextMenu?.node && selectedIds.has(contextMenu.node.id)
      ? selectedNodes
      : contextMenu?.node
      ? [contextMenu.node]
      : [];

  const contextTargetFiles = contextTargetNodes.filter((n) => !n.isFolder);
  const contextPasteDestination = contextMenu?.node
    ? contextMenu.node.isFolder
      ? contextMenu.node.id
      : contextMenu.node.parentId
    : rootDriveId;

  return (
    <aside className="h-full flex flex-col bg-zinc-900/95 border-l border-zinc-800 overflow-hidden">
      {/* En-tête du panneau éditeur */}
      <div className="px-4 py-3 border-b border-zinc-800 space-y-2 shrink-0 bg-zinc-950/60">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">Éditeur Google Drive (direct)</span>
            </h2>
            <p className="text-[11px] text-zinc-500 truncate">
              Glisser = déplacer · Ctrl+Glisser = copier fichier · Clic droit =
              actions
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => rootDriveId && openInlineCreateFolder(rootDriveId)}
              title="Créer un dossier à la racine"
              className="p-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-300 transition"
            >
              <FolderPlus className="w-4 h-4 text-sky-400" />
            </button>
            <button
              type="button"
              onClick={() => void refreshExpandedTree()}
              title="Recharger l'arborescence Google Drive"
              className="p-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-300 transition"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Fermer le mode édition"
              className="p-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-300 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Barre sélection multiple / presse-papiers */}
        {(selectedNodes.length > 0 || clipboard) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
            <div className="flex items-center gap-1.5 flex-wrap">
              {selectedNodes.length > 0 && (
                <>
                  <span className="px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300 font-semibold">
                    {selectedNodes.length} sélectionné(s)
                  </span>

                  {selectedFilesOnly.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setClipboard({
                          mode: 'copy',
                          items: selectedFilesOnly,
                        });
                        showToast(
                          `${selectedFilesOnly.length} fichier(s) copié(s) — clic droit sur un dossier → Coller`
                        );
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
                    >
                      <Copy className="w-3 h-3 text-emerald-400" />
                      Copier ({selectedFilesOnly.length})
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setClipboard({ mode: 'cut', items: selectedNodes });
                      showToast(
                        `${selectedNodes.length} élément(s) prêt(s) à déplacer — clic droit sur un dossier → Déplacer ici`
                      );
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
                  >
                    <Scissors className="w-3 h-3 text-sky-400" />
                    Couper
                  </button>

                  <button
                    type="button"
                    onClick={() => void executeTrash(selectedNodes)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-500/15 hover:bg-red-500/25 text-red-300 transition"
                  >
                    <Trash2 className="w-3 h-3" />
                    Corbeille
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="text-zinc-500 hover:text-zinc-300 px-1"
                  >
                    Effacer
                  </button>
                </>
              )}
            </div>

            {clipboard && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300">
                {clipboard.mode === 'copy' ? (
                  <Copy className="w-3 h-3" />
                ) : (
                  <Scissors className="w-3 h-3" />
                )}
                {clipboard.items.length} en mémoire
                <button
                  type="button"
                  onClick={() => setClipboard(null)}
                  className="ml-1 hover:text-amber-100"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
        )}

        {/* Bandeau de rappel pour synchroniser la vitrine à gauche */}
        {hasUnsyncedChanges && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
            <span>
              Modifications effectuées sur Drive. Clique sur{' '}
              <strong>Actualiser</strong> pour mettre à jour la vitrine.
            </span>
            <button
              type="button"
              onClick={() => {
                setHasUnsyncedChanges(false);
                onSyncVitrine();
              }}
              className="px-2 py-0.5 rounded bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold shrink-0 transition"
            >
              Actualiser la vitrine
            </button>
          </div>
        )}

        {busyMessage && (
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-xs text-sky-200">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{busyMessage}</span>
          </div>
        )}

        {toast && !busyMessage && (
          <div className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">
            {toast}
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start justify-between gap-2 px-2.5 py-2 rounded-lg bg-red-950/60 border border-red-500/40 text-xs text-red-200">
            <div className="flex items-start gap-1.5">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-red-300 hover:text-red-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Zone racine (accepte aussi le drop pour remonter un élément à la racine) */}
      <div
        onDragOver={(e) => rootDriveId && handleDragOverFolder(e, rootDriveId)}
        onDragLeave={() => {
          if (dragOverFolderId === rootDriveId) setDragOverFolderId(null);
        }}
        onDrop={(e) => rootDriveId && void handleDropOnFolder(e, rootDriveId)}
        onContextMenu={(e) => handleContextMenu(e, null)}
        onClick={() => setSelectedIds(new Set())}
        className={`flex-1 min-h-0 overflow-y-auto py-2 ${
          dragOverFolderId === rootDriveId
            ? 'ring-2 ring-inset ring-sky-400/60 bg-sky-500/5'
            : ''
        }`}
      >
        {loadingFolders['root'] && !rootDriveId ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-zinc-400 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
            <span>Chargement de l&apos;arborescence Google Drive...</span>
          </div>
        ) : rootDriveId ? (
          <>
            <div className="px-3 pb-1.5 mb-1 border-b border-zinc-800/70 flex items-center justify-between text-[11px] text-zinc-500">
              <span className="flex items-center gap-1.5 font-medium">
                <ImageIcon className="w-3.5 h-3.5 text-zinc-600" />
                Racine Google Drive
              </span>
              {dragOverFolderId === rootDriveId && (
                <span className="text-sky-400 font-semibold">
                  {dragIsCopy ? 'Copier à la racine' : 'Déplacer à la racine'}
                </span>
              )}
            </div>
            {renderTreeNodes(rootDriveId, 0)}
          </>
        ) : null}
      </div>

      {/* Menu contextuel clic droit */}
      {contextMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 w-56 rounded-xl bg-zinc-900 border border-zinc-700 shadow-2xl py-1.5 text-xs text-zinc-200"
        >
          {contextMenu.node && contextTargetNodes.length === 1 && (
            <button
              type="button"
              onClick={() => openInlineRename(contextMenu.node!)}
              className="w-full px-3 py-2 hover:bg-zinc-800 flex items-center gap-2 text-left transition"
            >
              <Pencil className="w-3.5 h-3.5 text-sky-400" />
              Renommer
            </button>
          )}

          {contextTargetFiles.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setClipboard({ mode: 'copy', items: contextTargetFiles });
                setContextMenu(null);
                showToast(
                  `${contextTargetFiles.length} fichier(s) copié(s) en mémoire`
                );
              }}
              className="w-full px-3 py-2 hover:bg-zinc-800 flex items-center gap-2 text-left transition"
            >
              <Copy className="w-3.5 h-3.5 text-emerald-400" />
              Copier{' '}
              {contextTargetFiles.length > 1
                ? `${contextTargetFiles.length} fichiers`
                : 'le fichier'}
            </button>
          )}

          {contextTargetNodes.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setClipboard({ mode: 'cut', items: contextTargetNodes });
                setContextMenu(null);
                showToast(
                  `${contextTargetNodes.length} élément(s) coupé(s) — clic droit sur la destination → Déplacer ici`
                );
              }}
              className="w-full px-3 py-2 hover:bg-zinc-800 flex items-center gap-2 text-left transition"
            >
              <Scissors className="w-3.5 h-3.5 text-amber-400" />
              Couper{' '}
              {contextTargetNodes.length > 1
                ? `(${contextTargetNodes.length})`
                : '(pour déplacer)'}
            </button>
          )}

          {clipboard && contextPasteDestination && (
            <button
              type="button"
              onClick={() => {
                const cb = clipboard;
                setContextMenu(null);
                if (cb.mode === 'copy') {
                  void executeCopyFiles(cb.items, contextPasteDestination);
                } else {
                  setClipboard(null);
                  void executeMove(cb.items, contextPasteDestination);
                }
              }}
              className="w-full px-3 py-2 hover:bg-zinc-800 flex items-center gap-2 text-left text-emerald-300 font-medium transition"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              {clipboard.mode === 'copy'
                ? `Coller la copie ici (${clipboard.items.length})`
                : `Déplacer ici (${clipboard.items.length})`}
            </button>
          )}

          {contextPasteDestination && (
            <button
              type="button"
              onClick={() => openInlineCreateFolder(contextPasteDestination)}
              className="w-full px-3 py-2 hover:bg-zinc-800 flex items-center gap-2 text-left transition"
            >
              <FolderPlus className="w-3.5 h-3.5 text-sky-400" />
              Nouveau dossier ici
            </button>
          )}

          {contextTargetNodes.length > 0 && (
            <>
              <div className="my-1 border-t border-zinc-800" />
              <button
                type="button"
                onClick={() => {
                  const targets = contextTargetNodes;
                  setContextMenu(null);
                  void executeTrash(targets);
                }}
                className="w-full px-3 py-2 hover:bg-red-500/20 text-red-300 flex items-center gap-2 text-left transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Mettre à la corbeille
                {contextTargetNodes.length > 1
                  ? ` (${contextTargetNodes.length})`
                  : ''}
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
