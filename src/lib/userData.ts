import { getDriveClient, resolveDriveItemPath, withDriveRetry } from './drive';
import {
  getDriveConfig,
  getDriveConfigVersion,
  isDriveConfigured,
} from './localConfig';

export interface FavoriteItem {
  id: string;
  name: string;
  parentName: string;
  coverImageId?: string;
  addedAt: string;
  comment?: string;
}

export interface CheckedItem {
  id: string;
  name: string;
  date: string; // YYYY-MM-DD
  ancestorIds: string[];
  comment?: string;
}

export interface UserMetadata {
  favorites: FavoriteItem[];
  checked: Record<string, CheckedItem>;
  customCovers?: Record<string, string>;
}

const DATA_FILENAME = '_vitrine_data.json';
const METADATA_TTL_MS = 30_000;

const DEFAULT_DATA: UserMetadata = {
  favorites: [],
  checked: {},
  customCovers: {},
};

// Cache mémoire du fileId et des métadonnées + file d'écriture séquentielle anti-conflit
let cachedDataFileId: string | null = null;
let cachedDataVersion = -1;
let cachedMetadata: UserMetadata | null = null;
let cachedMetadataAt = 0;
let writeQueue: Promise<unknown> = Promise.resolve();

export function invalidateUserMetadataCache(): void {
  cachedDataFileId = null;
  cachedMetadata = null;
  cachedMetadataAt = 0;
}

function ensureConfigVersion() {
  const version = getDriveConfigVersion();
  if (cachedDataVersion !== version) {
    cachedDataVersion = version;
    invalidateUserMetadataCache();
  }
}

async function findDataFileId(): Promise<string | null> {
  ensureConfigVersion();
  if (!isDriveConfigured()) return null;
  if (cachedDataFileId) return cachedDataFileId;

  const rootId = getDriveConfig().folderId;
  if (!rootId) return null;

  const drive = getDriveClient();
  const res = await withDriveRetry(() =>
    drive.files.list({
      q: `'${rootId}' in parents and name = '${DATA_FILENAME}' and trashed = false`,
      fields: 'files(id)',
      pageSize: 1,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    })
  );

  cachedDataFileId = res.data.files?.[0]?.id || null;
  return cachedDataFileId;
}

export async function getUserMetadata(forceFresh = false): Promise<UserMetadata> {
  ensureConfigVersion();
  if (
    !forceFresh &&
    cachedMetadata &&
    Date.now() - cachedMetadataAt < METADATA_TTL_MS
  ) {
    return {
      favorites: [...cachedMetadata.favorites],
      checked: { ...cachedMetadata.checked },
      customCovers: { ...(cachedMetadata.customCovers || {}) },
    };
  }

  try {
    const fileId = await findDataFileId();
    if (!fileId) {
      cachedMetadata = { favorites: [], checked: {}, customCovers: {} };
      cachedMetadataAt = Date.now();
      return { favorites: [], checked: {}, customCovers: {} };
    }

    const drive = getDriveClient();
    const res = await withDriveRetry(() =>
      drive.files.get(
        { fileId, alt: 'media', supportsAllDrives: true },
        { responseType: 'json' }
      )
    );

    const parsed = (res.data || {}) as Partial<UserMetadata>;
    const normalized: UserMetadata = {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      checked:
        parsed.checked && typeof parsed.checked === 'object'
          ? parsed.checked
          : {},
      customCovers:
        parsed.customCovers && typeof parsed.customCovers === 'object'
          ? parsed.customCovers
          : {},
    };
    cachedMetadata = normalized;
    cachedMetadataAt = Date.now();
    return {
      favorites: [...normalized.favorites],
      checked: { ...normalized.checked },
      customCovers: { ...(normalized.customCovers || {}) },
    };
  } catch (error) {
    console.error('Erreur lecture _vitrine_data.json:', error);
    cachedDataFileId = null;
    return { ...DEFAULT_DATA };
  }
}

export async function saveUserMetadata(data: UserMetadata): Promise<void> {
  ensureConfigVersion();
  const rootId = getDriveConfig().folderId;
  if (!rootId) {
    throw new Error('GOOGLE_DRIVE_FOLDER_ID manquant');
  }

  const drive = getDriveClient();
  const content = JSON.stringify(data, null, 2);
  const existingId = await findDataFileId();

  if (existingId) {
    await withDriveRetry(() =>
      drive.files.update({
        fileId: existingId,
        media: {
          mimeType: 'application/json',
          body: content,
        },
        supportsAllDrives: true,
      })
    );
  } else {
    const created = await withDriveRetry(() =>
      drive.files.create({
        requestBody: {
          name: DATA_FILENAME,
          parents: [rootId],
          mimeType: 'application/json',
        },
        media: {
          mimeType: 'application/json',
          body: content,
        },
        fields: 'id',
        supportsAllDrives: true,
      })
    );
    cachedDataFileId = created.data.id || null;
  }

  cachedMetadata = {
    favorites: [...data.favorites],
    checked: { ...data.checked },
    customCovers: { ...(data.customCovers || {}) },
  };
  cachedMetadataAt = Date.now();
}

export type UserMetadataPayload =
  | { action: 'toggleFavorite'; item: FavoriteItem }
  | { action: 'setFavorite'; item: FavoriteItem }
  | { action: 'removeFavorite'; id: string }
  | {
      action: 'setCheck';
      id: string;
      name: string;
      date: string;
      ancestorIds: string[];
      comment?: string;
    }
  | { action: 'removeCheck'; id: string }
  | { action: 'setCover'; folderId: string; imageId: string }
  | { action: 'removeCover'; folderId: string };

export async function updateUserMetadata(
  payload: UserMetadataPayload
): Promise<UserMetadata> {
  const run = async (): Promise<UserMetadata> => {
    const current = await getUserMetadata();

    if (payload.action === 'toggleFavorite') {
      const exists = current.favorites.some((f) => f.id === payload.item.id);
      if (exists) {
        current.favorites = current.favorites.filter(
          (f) => f.id !== payload.item.id
        );
      } else {
        current.favorites = [payload.item, ...current.favorites];
      }
    } else if (payload.action === 'setFavorite') {
      const idx = current.favorites.findIndex((f) => f.id === payload.item.id);
      if (idx >= 0) {
        current.favorites[idx] = {
          ...current.favorites[idx],
          ...payload.item,
        };
      } else {
        current.favorites = [payload.item, ...current.favorites];
      }
    } else if (payload.action === 'removeFavorite') {
      current.favorites = current.favorites.filter((f) => f.id !== payload.id);
    } else if (payload.action === 'setCheck') {
      const mergedAncestors = new Set<string>(
        (Array.isArray(payload.ancestorIds) ? payload.ancestorIds : []).filter(
          (id) => id && id !== 'root' && id !== 'favorites' && id !== 'history'
        )
      );
      mergedAncestors.add(payload.id);

      // Garantir côté serveur que toute la chaîne d'ancêtres jusqu'à la racine Drive est présente
      try {
        const resolved = await resolveDriveItemPath(payload.id);
        if (resolved) {
          for (const pid of resolved.pathIds) {
            mergedAncestors.add(pid);
          }
          if (resolved.parentModel) {
            mergedAncestors.add(resolved.parentModel.id);
          }
        }
      } catch {
        // continuer avec les ancêtres fournis par le client si Drive indisponible
      }

      current.checked[payload.id] = {
        id: payload.id,
        name: payload.name,
        date: payload.date,
        ancestorIds: Array.from(mergedAncestors),
        comment: payload.comment?.trim() || undefined,
      };
    } else if (payload.action === 'removeCheck') {
      delete current.checked[payload.id];
    } else if (payload.action === 'setCover') {
      if (!current.customCovers) current.customCovers = {};
      current.customCovers[payload.folderId] = payload.imageId;
    } else if (payload.action === 'removeCover') {
      if (current.customCovers) {
        delete current.customCovers[payload.folderId];
      }
    }

    await saveUserMetadata(current);
    return current;
  };

  // Sérialise les écritures rapides pour éviter tout écrasement concurrent
  const resultPromise = writeQueue.then(run, run);
  writeQueue = resultPromise.catch(() => {});
  return resultPromise;
}

// Répare automatiquement les anciens checks (ex: cochés depuis Favoris avant v2.1)
// dont les ancestorIds ne remontent pas jusqu'à une rubrique racine de la vitrine.
export async function ensureCheckedAncestorsComplete(
  data: UserMetadata,
  rootEntryIds: string[]
): Promise<UserMetadata> {
  if (!isDriveConfigured() || rootEntryIds.length === 0) {
    return data;
  }

  const rootIdSet = new Set(rootEntryIds);
  const itemsToRepair = Object.values(data.checked).filter((item) => {
    if (rootIdSet.has(item.id)) return false;
    const ancestors = Array.isArray(item.ancestorIds) ? item.ancestorIds : [];
    return !ancestors.some((id) => rootIdSet.has(id));
  });

  if (itemsToRepair.length === 0) {
    return data;
  }

  let modified = false;
  const nextChecked: Record<string, CheckedItem> = { ...data.checked };

  await Promise.all(
    itemsToRepair.map(async (item) => {
      try {
        const resolved = await resolveDriveItemPath(item.id);
        if (!resolved || resolved.pathIds.length === 0) return;

        const merged = new Set<string>(
          (Array.isArray(item.ancestorIds) ? item.ancestorIds : []).filter(
            (id) =>
              id && id !== 'root' && id !== 'favorites' && id !== 'history'
          )
        );
        for (const pid of resolved.pathIds) {
          merged.add(pid);
        }
        if (resolved.parentModel) {
          merged.add(resolved.parentModel.id);
        }
        merged.add(item.id);

        const nextAncestors = Array.from(merged);
        const prevAncestors = Array.isArray(item.ancestorIds)
          ? item.ancestorIds
          : [];
        if (
          nextAncestors.length !== prevAncestors.length ||
          nextAncestors.some((id) => !prevAncestors.includes(id))
        ) {
          nextChecked[item.id] = {
            ...item,
            ancestorIds: nextAncestors,
          };
          modified = true;
        }
      } catch (err) {
        console.error(`Erreur réparation ancêtres pour ${item.id}:`, err);
      }
    })
  );

  if (!modified) {
    return data;
  }

  const repaired: UserMetadata = {
    favorites: [...data.favorites],
    checked: nextChecked,
    customCovers: { ...(data.customCovers || {}) },
  };

  // Persiste la réparation sur Google Drive (une seule fois) via la file d'écriture
  try {
    const saveOp = async () => {
      await saveUserMetadata(repaired);
    };
    const p = writeQueue.then(saveOp, saveOp);
    writeQueue = p.catch(() => {});
    await p;
  } catch (err) {
    console.error('Erreur sauvegarde réparation ancêtres:', err);
  }

  return repaired;
}
