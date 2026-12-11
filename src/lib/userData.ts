import { drive } from './drive';
import { Readable } from 'stream';

export interface FavoriteItem {
  id: string;
  name: string;
  parentName: string;
  coverImageId?: string;
  addedAt: string;
}

export interface CheckedItem {
  id: string;
  name: string;
  date: string;
  ancestorIds?: string[]; // Liste des IDs de tous les dossiers parents + lui-même
}

export interface UserMetadata {
  favorites: FavoriteItem[];
  checked: Record<string, CheckedItem>;
}

const DATA_FILENAME = '_vitrine_data.json';

let cachedDataFileId: string | null = null;

async function findDataFileId(rootId: string): Promise<string | null> {
  if (cachedDataFileId) return cachedDataFileId;

  const res = await drive.files.list({
    q: `'${rootId}' in parents and name contains '_vitrine_data' and trashed = false`,
    fields: 'files(id, name)',
    pageSize: 5,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  const foundId = res.data.files?.[0]?.id || null;
  if (foundId) cachedDataFileId = foundId;
  return foundId;
}

export async function getUserMetadata(): Promise<UserMetadata> {
  const rootId = process.env.GOOGLE_DRIVE_FOLDER_ID;
  if (!rootId) return { favorites: [], checked: {} };

  try {
    const fileId = await findDataFileId(rootId);
    if (!fileId) return { favorites: [], checked: {} };

    const res = await drive.files.get(
      { fileId, alt: 'media', supportsAllDrives: true },
      { responseType: 'text' }
    );

    const rawText =
      typeof res.data === 'string' ? res.data : JSON.stringify(res.data || '');
    const raw = rawText.trim()
      ? JSON.parse(rawText)
      : { favorites: [], checked: {} };
    const data = raw as Partial<UserMetadata>;

    return {
      favorites: Array.isArray(data?.favorites) ? data.favorites : [],
      checked:
        data?.checked && typeof data.checked === 'object' ? data.checked : {},
    };
  } catch (error) {
    cachedDataFileId = null;
    console.error('Erreur lecture _vitrine_data.json:', error);
    return { favorites: [], checked: {} };
  }
}

export async function saveUserMetadata(data: UserMetadata): Promise<void> {
  const rootId = process.env.GOOGLE_DRIVE_FOLDER_ID;
  if (!rootId) throw new Error('GOOGLE_DRIVE_FOLDER_ID manquant');

  const existingFileId = await findDataFileId(rootId);
  if (!existingFileId) {
    throw new Error(
      `Fichier ${DATA_FILENAME} introuvable dans le dossier racine.`
    );
  }

  const jsonContent = JSON.stringify(data, null, 2);

  try {
    await drive.files.update({
      fileId: existingFileId,
      media: {
        mimeType: 'application/json',
        body: Readable.from([jsonContent]),
      },
      supportsAllDrives: true,
    });
  } catch (error) {
    cachedDataFileId = null;
    throw error;
  }
}