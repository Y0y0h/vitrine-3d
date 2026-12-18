import { promises as fsp } from 'fs';
import path from 'path';
import {
  clearJsonCache,
  getCacheDir,
  getDriveConfig,
  isDriveConfigured,
  type CacheSubDir,
} from './localConfig';
import {
  getCachedFolderChildren,
  getDriveAccessToken,
  getDriveClient,
  getStoredLibraryIndex,
  saveLibraryIndex,
  withDriveRetry,
  type LibraryIndexEntry,
} from './drive';

export interface CacheBucketStats {
  files: number;
  bytes: number;
}

export interface CacheStats {
  thumbs: CacheBucketStats;
  images: CacheBucketStats;
  stl: CacheBucketStats;
  json: CacheBucketStats;
  totalFiles: number;
  totalBytes: number;
  index: {
    exists: boolean;
    updatedAt: string | null;
    entriesCount: number;
    modelsCount: number;
    categoriesCount: number;
  };
}

export interface WarmCacheStatus {
  running: boolean;
  cancelled: boolean;
  phase: 'idle' | 'indexing' | 'thumbs' | 'done' | 'error';
  includeThumbs: boolean;
  scannedFolders: number;
  queuedFolders: number;
  indexedEntries: number;
  cachedThumbs: number;
  totalThumbs: number;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
}

let warmState: WarmCacheStatus = {
  running: false,
  cancelled: false,
  phase: 'idle',
  includeThumbs: false,
  scannedFolders: 0,
  queuedFolders: 0,
  indexedEntries: 0,
  cachedThumbs: 0,
  totalThumbs: 0,
  startedAt: null,
  finishedAt: null,
  error: null,
};

async function measureDir(subDir: CacheSubDir): Promise<CacheBucketStats> {
  const dir = getCacheDir(subDir);
  try {
    const names = await fsp.readdir(dir);
    let bytes = 0;
    let files = 0;
    await Promise.all(
      names.map(async (name) => {
        if (name.endsWith('.tmp')) return;
        try {
          const st = await fsp.stat(path.join(dir, name));
          if (st.isFile()) {
            files += 1;
            bytes += st.size;
          }
        } catch {
          // ignorer fichier supprimé en cours de lecture
        }
      })
    );
    return { files, bytes };
  } catch {
    return { files: 0, bytes: 0 };
  }
}

export async function getCacheStats(): Promise<CacheStats> {
  const [thumbs, images, stl, json] = await Promise.all([
    measureDir('thumbs'),
    measureDir('images'),
    measureDir('stl'),
    measureDir('json'),
  ]);

  const storedIndex = getStoredLibraryIndex();
  const entries = storedIndex?.entries || [];

  return {
    thumbs,
    images,
    stl,
    json,
    totalFiles: thumbs.files + images.files + stl.files + json.files,
    totalBytes: thumbs.bytes + images.bytes + stl.bytes + json.bytes,
    index: {
      exists: Boolean(storedIndex && entries.length > 0),
      updatedAt: storedIndex?.updatedAt || null,
      entriesCount: entries.length,
      modelsCount: entries.filter((e) => !e.isCategory).length,
      categoriesCount: entries.filter((e) => e.isCategory).length,
    },
  };
}

export async function purgeCache(targets: CacheSubDir[]): Promise<CacheStats> {
  for (const target of targets) {
    if (target === 'json') {
      clearJsonCache();
      continue;
    }
    const dir = getCacheDir(target);
    try {
      const names = await fsp.readdir(dir);
      await Promise.all(
        names.map((name) => fsp.unlink(path.join(dir, name)).catch(() => {}))
      );
    } catch {
      // ignorer
    }
  }
  return getCacheStats();
}

export function getWarmCacheStatus(): WarmCacheStatus {
  return { ...warmState };
}

export function cancelWarmCache(): WarmCacheStatus {
  if (warmState.running) {
    warmState.cancelled = true;
  }
  return { ...warmState };
}

async function downloadThumbIfMissing(imageId: string): Promise<void> {
  const thumbPath = path.join(getCacheDir('thumbs'), `${imageId}.webp`);
  try {
    await fsp.access(thumbPath);
    return; // Déjà en cache SSD
  } catch {
    // Non présent -> télécharger
  }

  const drive = getDriveClient();
  const meta = await withDriveRetry(() =>
    drive.files.get({
      fileId: imageId,
      fields: 'thumbnailLink',
      supportsAllDrives: true,
    })
  );

  let buffer: Buffer | null = null;
  if (meta.data.thumbnailLink) {
    const sizedUrl = meta.data.thumbnailLink.replace(/=s\d+$/, '=s500');
    const accessToken = await getDriveAccessToken();
    const res = await fetch(sizedUrl, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
    });
    if (res.ok) {
      buffer = Buffer.from(await res.arrayBuffer());
    }
  }

  if (!buffer) {
    const rawRes = await withDriveRetry(() =>
      drive.files.get(
        { fileId: imageId, alt: 'media', supportsAllDrives: true },
        { responseType: 'arraybuffer' }
      )
    );
    buffer = Buffer.from(rawRes.data as ArrayBuffer);
  }

  const tmpPath = `${thumbPath}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmpPath, buffer);
  await fsp.rename(tmpPath, thumbPath);
}

export function startWarmCache(options: {
  includeThumbs?: boolean;
  forceRescan?: boolean;
}): WarmCacheStatus {
  if (warmState.running) {
    return { ...warmState };
  }

  if (!isDriveConfigured()) {
    warmState = {
      ...warmState,
      running: false,
      phase: 'error',
      error: 'Google Drive non configuré.',
    };
    return { ...warmState };
  }

  const includeThumbs = Boolean(options.includeThumbs);
  const forceRescan = Boolean(options.forceRescan);

  warmState = {
    running: true,
    cancelled: false,
    phase: 'indexing',
    includeThumbs,
    scannedFolders: 0,
    queuedFolders: 1,
    indexedEntries: 0,
    cachedThumbs: 0,
    totalThumbs: 0,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
  };

  void (async () => {
    try {
      if (forceRescan) {
        clearJsonCache();
      }

      const rootId = getDriveConfig().folderId;
      const entries: LibraryIndexEntry[] = [];
      const visited = new Set<string>();

      interface QueueItem {
        folderId: string;
        pathIds: string[];
        pathLabels: string[];
      }

      const queue: QueueItem[] = [
        { folderId: rootId, pathIds: [], pathLabels: [] },
      ];

      // Phase 1 : Parcours BFS contrôlé des rubriques pour construire l'index global complet
      while (queue.length > 0 && !warmState.cancelled) {
        const batch = queue.splice(0, 3);
        await Promise.all(
          batch.map(async (item) => {
            if (warmState.cancelled || visited.has(item.folderId)) return;
            visited.add(item.folderId);

            const res = await getCachedFolderChildren(item.folderId);
            warmState.scannedFolders += 1;

            for (const entry of res.entries) {
              const parentId = item.folderId === rootId ? 'root' : item.folderId;
              entries.push({
                id: entry.id,
                rawName: entry.rawName,
                displayName: entry.displayName,
                isCategory: entry.isCategory,
                coverImageId: entry.coverImageId,
                parentId,
                pathIds: item.pathIds,
                pathLabels: item.pathLabels,
              });
              warmState.indexedEntries = entries.length;

              if (entry.isCategory && !visited.has(entry.id)) {
                queue.push({
                  folderId: entry.id,
                  pathIds: [...item.pathIds, entry.id],
                  pathLabels: [...item.pathLabels, entry.displayName],
                });
                warmState.queuedFolders += 1;
              }
            }
          })
        );
      }

      // Sauvegarder l'index même en cas d'arrêt partiel s'il y a des résultats
      if (entries.length > 0) {
        saveLibraryIndex({
          updatedAt: new Date().toISOString(),
          totalFoldersScanned: warmState.scannedFolders,
          entries,
        });
      }

      // Phase 2 : Pré-cache des miniatures de couverture (optionnel)
      if (includeThumbs && !warmState.cancelled) {
        warmState.phase = 'thumbs';
        const thumbIds = Array.from(
          new Set(
            entries
              .map((e) => e.coverImageId)
              .filter((id): id is string => Boolean(id))
          )
        );
        warmState.totalThumbs = thumbIds.length;

        let cursor = 0;
        const worker = async () => {
          while (cursor < thumbIds.length && !warmState.cancelled) {
            const imgId = thumbIds[cursor++];
            try {
              await downloadThumbIfMissing(imgId);
            } catch {
              // ignorer une miniature isolée en échec
            }
            warmState.cachedThumbs += 1;
          }
        };

        await Promise.all(Array.from({ length: 6 }, () => worker()));
      }

      warmState.running = false;
      warmState.phase = 'done';
      warmState.finishedAt = new Date().toISOString();
    } catch (err) {
      warmState.running = false;
      warmState.phase = 'error';
      warmState.error =
        err instanceof Error ? err.message : 'Erreur lors du pré-cache';
      warmState.finishedAt = new Date().toISOString();
    }
  })();

  return { ...warmState };
}
