import { getDriveClient } from './drive';
import { getDriveConfig, isDriveConfigured } from './localConfig';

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

const DEFAULT_DATA: UserMetadata = {
  favorites: [],
  checked: {},
};

async function findDataFileId(): Promise<string | null> {
  if (!isDriveConfigured()) return null;
  const rootId = getDriveConfig().folderId;
  if (!rootId) return null;

  const drive = getDriveClient();
  const res = await drive.files.list({
    q: `'${rootId}' in parents and name = '${DATA_FILENAME}' and trashed = false`,
    fields: 'files(id)',
    pageSize: 1,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  return res.data.files?.[0]?.id || null;
}

export async function getUserMetadata(): Promise<UserMetadata> {
  try {
    const fileId = await findDataFileId();
    if (!fileId) return { ...DEFAULT_DATA };

    const drive = getDriveClient();
    const res = await drive.files.get(
      { fileId, alt: 'media', supportsAllDrives: true },
      { responseType: 'json' }
    );

    const parsed = res.data as Partial<UserMetadata>;
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      checked:
        parsed.checked && typeof parsed.checked === 'object'
          ? parsed.checked
          : {},
    };
  } catch (error) {
    console.error('Erreur lecture _vitrine_data.json:', error);
    return { ...DEFAULT_DATA };
  }
}

export async function saveUserMetadata(data: UserMetadata): Promise<void> {
  const rootId = getDriveConfig().folderId;
  if (!rootId) {
    throw new Error('GOOGLE_DRIVE_FOLDER_ID manquant');
  }

  const drive = getDriveClient();
  const content = JSON.stringify(data, null, 2);
  const existingId = await findDataFileId();

  if (existingId) {
    await drive.files.update({
      fileId: existingId,
      media: {
        mimeType: 'application/json',
        body: content,
      },
      supportsAllDrives: true,
    });
  } else {
    await drive.files.create({
      requestBody: {
        name: DATA_FILENAME,
        parents: [rootId],
        mimeType: 'application/json',
      },
      media: {
        mimeType: 'application/json',
        body: content,
      },
      supportsAllDrives: true,
    });
  }
}

export async function updateUserMetadata(
  payload:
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
): Promise<UserMetadata> {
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
}