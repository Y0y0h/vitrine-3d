import { google, drive_v3 } from 'googleapis';
import {
  getDriveConfig,
  isDriveConfigured,
  readJsonCache,
  writeJsonCache,
} from './localConfig';

const SCOPES = ['https://www.googleapis.com/auth/drive'];

export function getDriveClient(): drive_v3.Drive {
  const cfg = getDriveConfig();
  const auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: cfg.clientEmail,
      private_key: cfg.privateKey,
    },
    scopes: SCOPES,
  });
  return google.drive({ version: 'v3', auth });
}

export async function getDriveAccessToken(): Promise<string | null | undefined> {
  const cfg = getDriveConfig();
  const auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: cfg.clientEmail,
      private_key: cfg.privateKey,
    },
    scopes: SCOPES,
  });
  return auth.getAccessToken();
}

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  isStl: boolean;
  isImage: boolean;
  isPdf: boolean;
}

export interface BrowseEntry {
  id: string;
  rawName: string;
  displayName: string;
  isCategory: boolean;
  coverImageId?: string;
}

export interface FolderBrowseResult {
  folderId: string;
  entries: BrowseEntry[];
}

export interface FolderNode {
  id: string;
  name: string;
  files: DriveItem[];
  images: DriveItem[];
  subFolders: FolderNode[];
  totalFilesCount: number;
}

export interface ModelDetails {
  id: string;
  name: string;
  description?: string;
  images: DriveItem[];
  folderTree: FolderNode[];
  totalStlCount: number;
}

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
const CATEGORY_PREFIX_REGEX = /^\d+\s*\.\s*/;

function isImageFile(name: string, mimeType: string): boolean {
  const lower = name.toLowerCase();
  return (
    mimeType.startsWith('image/') ||
    IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext))
  );
}

function isStlFile(name: string): boolean {
  return name.toLowerCase().endsWith('.stl');
}

function isPdfFile(name: string, mimeType: string): boolean {
  return (
    name.toLowerCase().endsWith('.pdf') || mimeType === 'application/pdf'
  );
}

function parseFolderName(rawName: string): {
  displayName: string;
  isCategory: boolean;
} {
  const isCategory = CATEGORY_PREFIX_REGEX.test(rawName);
  const displayName = isCategory
    ? rawName.replace(CATEGORY_PREFIX_REGEX, '').trim()
    : rawName.trim();
  return { displayName: displayName || rawName, isCategory };
}

async function listAllChildren(
  drive: drive_v3.Drive,
  folderId: string
): Promise<drive_v3.Schema$File[]> {
  const allFiles: drive_v3.Schema$File[] = [];
  let pageToken: string | undefined = undefined;

  do {
    const res: { data: drive_v3.Schema$FileList } = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType, size)',
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    if (res.data.files) {
      allFiles.push(...res.data.files);
    }
    pageToken = res.data.nextPageToken || undefined;
  } while (pageToken);

  return allFiles.filter(
    (f) => f.id && f.name && !f.name.startsWith('_vitrine_data')
  );
}

// Recherche une image de couverture (directe ou au premier sous-niveau)
async function findCoverImage(
  drive: drive_v3.Drive,
  folderId: string
): Promise<string | undefined> {
  const children = await listAllChildren(drive, folderId);

  const directImg = children.find(
    (f) =>
      f.mimeType !== 'application/vnd.google-apps.folder' &&
      isImageFile(f.name!, f.mimeType || '')
  );
  if (directImg?.id) return directImg.id;

  const subFolders = children
    .filter((f) => f.mimeType === 'application/vnd.google-apps.folder')
    .sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', 'fr', { numeric: true })
    );

  for (const sub of subFolders.slice(0, 4)) {
    const subChildren = await listAllChildren(drive, sub.id!);
    const subImg = subChildren.find(
      (f) =>
        f.mimeType !== 'application/vnd.google-apps.folder' &&
        isImageFile(f.name!, f.mimeType || '')
    );
    if (subImg?.id) return subImg.id;
  }

  return undefined;
}

// Charge le contenu d'un dossier de navigation (avec cache disque persistant)
async function fetchFolderEntries(folderId: string): Promise<FolderBrowseResult> {
  const cacheKey = `browse_${folderId}`;
  const cached = readJsonCache<FolderBrowseResult>(cacheKey);
  if (cached) {
    return cached;
  }

  const drive = getDriveClient();
  const children = await listAllChildren(drive, folderId);

  const folders = children
    .filter((f) => f.mimeType === 'application/vnd.google-apps.folder')
    .sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', 'fr', { numeric: true })
    );

  const entries: BrowseEntry[] = await Promise.all(
    folders.map(async (folder) => {
      const rawName = folder.name!;
      const { displayName, isCategory } = parseFolderName(rawName);
      const coverImageId = await findCoverImage(drive, folder.id!);

      return {
        id: folder.id!,
        rawName,
        displayName,
        isCategory,
        coverImageId,
      };
    })
  );

  entries.sort((a, b) => {
    if (a.isCategory !== b.isCategory) {
      return a.isCategory ? -1 : 1;
    }
    return a.rawName.localeCompare(b.rawName, 'fr', { numeric: true });
  });

  const result: FolderBrowseResult = { folderId, entries };
  writeJsonCache(cacheKey, result);
  return result;
}

// Construit récursivement l'arborescence d'un modèle 3D
async function buildFolderTree(
  drive: drive_v3.Drive,
  folderId: string,
  folderName: string,
  allImagesCollector: DriveItem[]
): Promise<FolderNode> {
  const children = await listAllChildren(drive, folderId);

  const files: DriveItem[] = [];
  const images: DriveItem[] = [];
  const subFolderRaw: Array<{ id: string; name: string }> = [];

  for (const child of children) {
    const id = child.id!;
    const name = child.name!;
    const mimeType = child.mimeType || '';

    if (mimeType === 'application/vnd.google-apps.folder') {
      subFolderRaw.push({ id, name });
    } else if (isImageFile(name, mimeType)) {
      const imgItem: DriveItem = {
        id,
        name,
        mimeType,
        size: child.size || undefined,
        isStl: false,
        isImage: true,
        isPdf: false,
      };
      images.push(imgItem);
      allImagesCollector.push(imgItem);
    } else {
      files.push({
        id,
        name,
        mimeType,
        size: child.size || undefined,
        isStl: isStlFile(name),
        isImage: false,
        isPdf: isPdfFile(name, mimeType),
      });
    }
  }

  files.sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));
  images.sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));
  subFolderRaw.sort((a, b) =>
    a.name.localeCompare(b.name, 'fr', { numeric: true })
  );

  const subFolders = await Promise.all(
    subFolderRaw.map((sub) =>
      buildFolderTree(drive, sub.id, sub.name, allImagesCollector)
    )
  );

  const subFilesCount = subFolders.reduce(
    (sum, sub) => sum + sub.totalFilesCount,
    0
  );

  return {
    id: folderId,
    name: folderName,
    files,
    images,
    subFolders,
    totalFilesCount: files.length + subFilesCount,
  };
}

function countStlInTree(nodes: FolderNode[]): number {
  let count = 0;
  for (const node of nodes) {
    count += node.files.filter((f) => f.isStl).length;
    count += countStlInTree(node.subFolders);
  }
  return count;
}

export async function getCachedModelDetails(
  modelId: string
): Promise<ModelDetails> {
  const cacheKey = `model_${modelId}`;
  const cached = readJsonCache<ModelDetails>(cacheKey);
  if (cached) {
    return cached;
  }

  const drive = getDriveClient();
  const meta = await drive.files.get({
    fileId: modelId,
    fields: 'id, name, description',
    supportsAllDrives: true,
  });

  const modelName = meta.data.name || 'Modèle 3D';
  const allImages: DriveItem[] = [];

  const rootNode = await buildFolderTree(drive, modelId, modelName, allImages);

  const folderTree: FolderNode[] =
    rootNode.files.length > 0
      ? [
          {
            id: rootNode.id,
            name: 'Fichiers principaux',
            files: rootNode.files,
            images: rootNode.images,
            subFolders: [],
            totalFilesCount: rootNode.files.length,
          },
          ...rootNode.subFolders,
        ]
      : rootNode.subFolders;

  const details: ModelDetails = {
    id: modelId,
    name: parseFolderName(modelName).displayName,
    description: meta.data.description || undefined,
    images: allImages,
    folderTree,
    totalStlCount: countStlInTree(folderTree),
  };

  writeJsonCache(cacheKey, details);
  return details;
}

export async function getCachedFolderChildren(
  folderId?: string
): Promise<FolderBrowseResult> {
  if (!isDriveConfigured()) {
    return { folderId: 'unconfigured', entries: [] };
  }
  const targetId = folderId || getDriveConfig().folderId;
  if (!targetId) {
    return { folderId: 'root', entries: [] };
  }
  return fetchFolderEntries(targetId);
}