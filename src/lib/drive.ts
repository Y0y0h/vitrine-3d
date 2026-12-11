import { google } from 'googleapis';
import { unstable_cache } from 'next/cache';

const auth = new google.auth.GoogleAuth({
  credentials: {
    client_email: process.env.GOOGLE_CLIENT_EMAIL,
    private_key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
  },
  scopes: ['https://www.googleapis.com/auth/drive'],
});

export const drive = google.drive({ version: 'v3', auth });

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  isStl: boolean;
}

export interface FolderNode {
  id: string;
  name: string;
  files: DriveItem[];
  images: DriveItem[];
  subFolders: FolderNode[];
  totalFilesCount: number;
}

export interface BrowseEntry {
  id: string;
  rawName: string;
  displayName: string;
  isCategory: boolean; // true si le nom commence par "1.", "2.", "3."...
  coverImageId?: string;
}

export interface FolderBrowseResult {
  folderId: string;
  entries: BrowseEntry[];
}

export interface ModelDetails {
  id: string;
  images: DriveItem[];
  folderTree: FolderNode[];
  totalStlCount: number;
  description?: string;
}

// Détecte un préfixe numéroté de type "1.Nom", "2. Nom", "12.Nom"
const CATEGORY_PREFIX_REGEX = /^(\d+)\.\s*(.+)$/;
const PRINT_FILE_REGEX = /\.(stl|3mf|obj|lys|chitubox|ctb|zip|rar|7z)$/i;
const IMAGE_FILE_REGEX = /\.(jpg|jpeg|png|webp|gif|avif)$/i;

export function parseFolderLabel(rawName: string): {
  isCategory: boolean;
  displayName: string;
} {
  const match = rawName.match(CATEGORY_PREFIX_REGEX);
  if (match) {
    return {
      isCategory: true,
      displayName: match[2].trim(),
    };
  }
  return {
    isCategory: false,
    displayName: rawName,
  };
}

// Trouve une image de couverture (directe ou dans un sous-dossier jusqu'à 2 niveaux)
async function findCoverImage(folderId: string, depth = 0): Promise<string | undefined> {
  if (depth > 2) return undefined;

  const res = await drive.files.list({
    q: `'${folderId}' in parents and trashed = false`,
    fields: 'files(id, name, mimeType)',
    pageSize: 25,
    orderBy: 'name',
  });

  const items = res.data.files || [];

  const directImg = items.find(
    (f) =>
      f.id &&
      f.name &&
      (f.mimeType?.startsWith('image/') || IMAGE_FILE_REGEX.test(f.name))
  );
  if (directImg?.id) return directImg.id;

  const firstSub = items.find(
    (f) => f.id && f.mimeType === 'application/vnd.google-apps.folder'
  );
  if (firstSub?.id) {
    return findCoverImage(firstSub.id, depth + 1);
  }

  return undefined;
}

// Liste le contenu d'un dossier de navigation (racine ou sous-catégorie "1.", "2."...)
export const getCachedFolderChildren = unstable_cache(
  async (folderId?: string): Promise<FolderBrowseResult> => {
    const targetId = folderId || process.env.GOOGLE_DRIVE_FOLDER_ID;
    if (!targetId) throw new Error('GOOGLE_DRIVE_FOLDER_ID manquant');

    const res = await drive.files.list({
      q: `'${targetId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: 'files(id, name)',
      pageSize: 1000,
      orderBy: 'name',
    });

    const folders = res.data.files || [];
    const entries: BrowseEntry[] = [];

    // Parallélisation par paquets de 10 pour récupérer les miniatures rapidement
    for (let i = 0; i < folders.length; i += 10) {
      const batch = folders.slice(i, i + 10);
      const batchResults = await Promise.all(
        batch.map(async (f) => {
          if (!f.id || !f.name) return null;
          const { isCategory, displayName } = parseFolderLabel(f.name);
          const coverImageId = await findCoverImage(f.id);
          return {
            id: f.id,
            rawName: f.name,
            displayName,
            isCategory,
            coverImageId,
          };
        })
      );

      for (const item of batchResults) {
        if (item) entries.push(item);
      }
    }

    return {
      folderId: targetId,
      entries,
    };
  },
  ['vitrine-folder-browse'],
  { revalidate: 86400, tags: ['drive-data'] }
);

// Exploration récursive de l'arborescence d'un modèle final
async function buildFolderNode(
  folderId: string,
  folderName: string,
  allModelImages: DriveItem[]
): Promise<FolderNode | null> {
  const res = await drive.files.list({
    q: `'${folderId}' in parents and trashed = false`,
    fields: 'files(id, name, mimeType, size)',
    pageSize: 1000,
    orderBy: 'name',
  });

  const items = res.data.files || [];
  const files: DriveItem[] = [];
  const images: DriveItem[] = [];
  const childFolderMeta: { id: string; name: string }[] = [];

  for (const item of items) {
    if (!item.id || !item.name || !item.mimeType) continue;

    if (item.mimeType === 'application/vnd.google-apps.folder') {
      childFolderMeta.push({ id: item.id, name: item.name });
    } else if (PRINT_FILE_REGEX.test(item.name)) {
      files.push({
        id: item.id,
        name: item.name,
        mimeType: item.mimeType,
        size: item.size || undefined,
        isStl: item.name.toLowerCase().endsWith('.stl'),
      });
    } else if (
      item.mimeType.startsWith('image/') ||
      IMAGE_FILE_REGEX.test(item.name)
    ) {
      const imgItem: DriveItem = {
        id: item.id,
        name: item.name,
        mimeType: item.mimeType,
        size: item.size || undefined,
        isStl: false,
      };
      images.push(imgItem);
      allModelImages.push(imgItem);
    }
  }

  const subFolders: FolderNode[] = [];
  for (const child of childFolderMeta) {
    const childNode = await buildFolderNode(child.id, child.name, allModelImages);
    if (childNode) subFolders.push(childNode);
  }

  const subFilesTotal = subFolders.reduce((acc, s) => acc + s.totalFilesCount, 0);
  const totalFilesCount = files.length + subFilesTotal;

  if (totalFilesCount === 0 && images.length === 0 && subFolders.length === 0) {
    return null;
  }

  return {
    id: folderId,
    name: folderName,
    files,
    images,
    subFolders,
    totalFilesCount,
  };
}

export const getCachedModelDetails = unstable_cache(
  async (folderId: string): Promise<ModelDetails> => {
    const res = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'files(id, name, mimeType, size)',
      pageSize: 1000,
      orderBy: 'name',
    });

    const items = res.data.files || [];
    const images: DriveItem[] = [];
    const rootPrintFiles: DriveItem[] = [];
    const innerFolders: { id: string; name: string }[] = [];
    let description = '';

    for (const item of items) {
      if (!item.id || !item.name || !item.mimeType) continue;
      const lowerName = item.name.toLowerCase();

      if (item.mimeType === 'application/vnd.google-apps.folder') {
        innerFolders.push({ id: item.id, name: item.name });
      } else if (
        item.mimeType.startsWith('image/') ||
        IMAGE_FILE_REGEX.test(lowerName)
      ) {
        images.push({
          id: item.id,
          name: item.name,
          mimeType: item.mimeType,
          size: item.size || undefined,
          isStl: false,
        });
      } else if (PRINT_FILE_REGEX.test(lowerName)) {
        rootPrintFiles.push({
          id: item.id,
          name: item.name,
          mimeType: item.mimeType,
          size: item.size || undefined,
          isStl: lowerName.endsWith('.stl'),
        });
      } else if (lowerName === 'description.txt' || lowerName === 'info.txt') {
        const txtRes = await drive.files.get(
          { fileId: item.id, alt: 'media' },
          { responseType: 'text' }
        );
        description = String(txtRes.data || '');
      }
    }

    const folderTree: FolderNode[] = [];
    if (rootPrintFiles.length > 0) {
      folderTree.push({
        id: `${folderId}-root`,
        name: 'Fichiers principaux',
        files: rootPrintFiles,
        images: [],
        subFolders: [],
        totalFilesCount: rootPrintFiles.length,
      });
    }

    for (const sub of innerFolders) {
      const node = await buildFolderNode(sub.id, sub.name, images);
      if (node) folderTree.push(node);
    }

    const totalStlCount = folderTree.reduce((acc, n) => acc + n.totalFilesCount, 0);

    return {
      id: folderId,
      images,
      folderTree,
      totalStlCount,
      description,
    };
  },
  ['vitrine-model-details'],
  { revalidate: 86400, tags: ['drive-data'] }
);