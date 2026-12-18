import { getDriveClient, withDriveRetry } from './drive';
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
}

const DATA_FILENAME = '_vitrine_data.json';
const METADATA_TTL_MS = 30_000;

const DEFAULT_DATA: UserMetadata = {
  favorites: [],
  checked: {},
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
    };
  }

  try {
    const fileId = await findDataFileId();
    if (!fileId) {
      cachedMetadata = { favorites: [], checked: {} };
      cachedMetadataAt = Date.now();
      return { favorites: [], checked: {} };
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
    };
    cachedMetadata = normalized;
    cachedMetadataAt = Date.now();
    return {
      favorites: [...normalized.favorites],
      checked: { ...normalized.checked },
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
  | { action: 'removeCheck'; id: string };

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
      current.checked[payload.id] = {
        id: payload.id,
        name: payload.name,
        date: payload.date,
        ancestorIds: payload.ancestorIds,
        comment: payload.comment?.trim() || undefined,
      };
    } else if (payload.action === 'removeCheck') {
      delete current.checked[payload.id];
    }

    await saveUserMetadata(current);
    return current;
  };

  // Sérialise les écritures rapides pour éviter tout écrasement concurrent
  const resultPromise = writeQueue.then(run, run);
  writeQueue = resultPromise.catch(() => {});
  return resultPromise;
}
