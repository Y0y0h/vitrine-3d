import { google, drive_v3 } from 'googleapis';
import {
  getDriveConfig,
  getDriveConfigVersion,
  isDriveConfigured,
  readJsonCache,
  writeJsonCache,
} from './localConfig';

const SCOPES = ['https://www.googleapis.com/auth/drive'];
const DRIVE_CONCURRENCY = 8;

// Singleton GoogleAuth + client Drive (réutilise le token OAuth sans renégociation à chaque requête)
function createGoogleAuth() {
  const cfg = getDriveConfig();
  return new google.auth.GoogleAuth({
    credentials: {
      client_email: cfg.clientEmail,
      private_key: cfg.privateKey,
    },
    scopes: SCOPES,
  });
}

let cachedAuth: ReturnType<typeof createGoogleAuth> | null = null;
let cachedDrive: drive_v3.Drive | null = null;
let cachedAuthVersion = -1;

// Déduplication des requêtes en vol (ex: prefetch au survol + clic simultané)
const inFlightBrowse = new Map<string, Promise<FolderBrowseResult>>();
const inFlightModel = new Map<string, Promise<ModelDetails>>();

function getGoogleAuth() {
  const version = getDriveConfigVersion();
  if (cachedAuth && cachedAuthVersion === version) {
    return cachedAuth;
  }
  const auth = createGoogleAuth();
  cachedAuth = auth;
  cachedDrive = google.drive({ version: 'v3', auth });
  cachedAuthVersion = version;
  return auth;
}

export function getDriveClient(): drive_v3.Drive {
  getGoogleAuth();
  return cachedDrive!;
}

export async function getDriveAccessToken(): Promise<string | null | undefined> {
  const auth = getGoogleAuth();
  return auth.getAccessToken();
}

// Exécute des promesses avec une limite de concurrence adaptée à l'API Google Drive
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex++;
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
    }
  }

  const workerCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

// Retry automatique avec backoff exponentiel sur rate-limit Google Drive (429/403/5xx)
export async function withDriveRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 3
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err: unknown) {
      const status =
        (err as { code?: number; status?: number; response?: { status?: number } })
          ?.response?.status ??
        (err as { code?: number; status?: number })?.code ??
        (err as { status?: number })?.status;

      const isRetryable =
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        (status === 403 &&
          String((err as Error)?.message || '')
            .toLowerCase()
            .includes('rate'));

      if (!isRetryable || attempt >= maxRetries) {
        throw err;
      }

      const delayMs = 300 * Math.pow(2, attempt) + Math.floor(Math.random() * 150);
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  isStl: boolean;
  isLys?: boolean;
  isImage: boolean;
  isPdf: boolean;
}

export interface LibraryIndexEntry {
  id: string;
  rawName: string;
  displayName: string;
  isCategory: boolean;
  coverImageId?: string;
  parentId: string;
  pathIds: string[];
  pathLabels: string[];
}

export interface LibraryIndex {
  updatedAt: string;
  totalFoldersScanned: number;
  entries: LibraryIndexEntry[];
}

export interface ResolvedItemPath {
  id: string;
  name: string;
  isCategory: boolean;
  /** IDs des catégories/modèles ancêtres depuis la racine (exclut 'root' et l'item lui-même) */
  pathIds: string[];
  /** Libellés lisibles correspondants */
  pathLabels: string[];
  /** Si l'item est un sous-dossier interne d'un modèle, l'entrée du modèle parent */
  parentModel?: BrowseEntry;
  /** Dossier de la vitrine où se trouve le modèle (ou 'root') */
  browseFolderId: string;
  /** Breadcrumbs jusqu'au dossier de la vitrine contenant le modèle */
  browseBreadcrumbs: Array<{ id: string; label: string }>;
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

function isLysFile(name: string): boolean {
  return name.toLowerCase().endsWith('.lys');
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
  folderId: string,
  fields = 'nextPageToken, files(id, name, mimeType, size)'
): Promise<drive_v3.Schema$File[]> {
  const allFiles: drive_v3.Schema$File[] = [];
  let pageToken: string | undefined = undefined;

  do {
    const currentToken: string | undefined = pageToken;
    const res: { data: drive_v3.Schema$FileList } = await withDriveRetry(() =>
      drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields,
        pageSize: 1000,
        pageToken: currentToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      })
    );

    if (res.data.files) {
      allFiles.push(...res.data.files);
    }
    pageToken = res.data.nextPageToken || undefined;
  } while (pageToken);

  return allFiles.filter(
    (f) => f.id && f.name && !f.name.startsWith('_vitrine_data')
  );
}

// Requête légère (1 seule page, uniquement images + sous-dossiers) pour trouver rapidement une couverture
async function listCoverCandidates(
  drive: drive_v3.Drive,
  folderId: string
): Promise<drive_v3.Schema$File[]> {
  const res = await withDriveRetry(() =>
    drive.files.list({
      q: `'${folderId}' in parents and trashed = false and (mimeType contains 'image/' or mimeType = 'application/vnd.google-apps.folder')`,
      fields: 'files(id, name, mimeType)',
      pageSize: 100,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    })
  );

  return (res.data.files || []).filter(
    (f) => f.id && f.name && !f.name.startsWith('_vitrine_data')
  );
}

// Recherche une image de couverture (directe ou au premier sous-niveau)
async function findCoverImage(
  drive: drive_v3.Drive,
  folderId: string
): Promise<string | undefined> {
  const children = await listCoverCandidates(drive, folderId);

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
    const subChildren = await listCoverCandidates(drive, sub.id!);
    const subImg = subChildren.find(
      (f) =>
        f.mimeType !== 'application/vnd.google-apps.folder' &&
        isImageFile(f.name!, f.mimeType || '')
    );
    if (subImg?.id) return subImg.id;
  }

  return undefined;
}

// Charge le contenu d'un dossier de navigation (avec cache RAM + SSD et déduplication en vol)
async function fetchFolderEntries(folderId: string): Promise<FolderBrowseResult> {
  const cacheKey = `browse_${folderId}`;
  const cached = readJsonCache<FolderBrowseResult>(cacheKey);
  if (cached) {
    return cached;
  }

  const existing = inFlightBrowse.get(folderId);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    const drive = getDriveClient();
    const res = await withDriveRetry(() =>
      drive.files.list({
        q: `'${folderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: 'nextPageToken, files(id, name, mimeType)',
        pageSize: 1000,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      })
    );

    const folders: drive_v3.Schema$File[] = [...(res.data.files || [])];
    let pageToken: string | undefined = res.data.nextPageToken || undefined;
    while (pageToken) {
      const currentToken: string | undefined = pageToken;
      const nextRes: { data: drive_v3.Schema$FileList } = await withDriveRetry(
        () =>
          drive.files.list({
            q: `'${folderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
            fields: 'nextPageToken, files(id, name, mimeType)',
            pageSize: 1000,
            pageToken: currentToken,
            supportsAllDrives: true,
            includeItemsFromAllDrives: true,
          })
      );
      if (nextRes.data.files) {
        folders.push(...nextRes.data.files);
      }
      pageToken = nextRes.data.nextPageToken || undefined;
    }

    const validFolders = folders
      .filter((f) => f.id && f.name && !f.name.startsWith('_vitrine_data'))
      .sort((a, b) =>
        (a.name || '').localeCompare(b.name || '', 'fr', { numeric: true })
      );

    const entries: BrowseEntry[] = await mapWithConcurrency(
      validFolders,
      DRIVE_CONCURRENCY,
      async (folder) => {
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
      }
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
  })();

  inFlightBrowse.set(folderId, promise);
  try {
    return await promise;
  } finally {
    inFlightBrowse.delete(folderId);
  }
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
        isLys: false,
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
        isLys: isLysFile(name),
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

  const subFolders = await mapWithConcurrency(
    subFolderRaw,
    DRIVE_CONCURRENCY,
    (sub) => buildFolderTree(drive, sub.id, sub.name, allImagesCollector)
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

  const existing = inFlightModel.get(modelId);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    const drive = getDriveClient();
    const meta = await withDriveRetry(() =>
      drive.files.get({
        fileId: modelId,
        fields: 'id, name, description',
        supportsAllDrives: true,
      })
    );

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
  })();

  inFlightModel.set(modelId, promise);
  try {
    return await promise;
  } finally {
    inFlightModel.delete(modelId);
  }
}

export async function getCachedFolderChildren(
  folderId?: string
): Promise<FolderBrowseResult> {
  if (!isDriveConfigured()) {
    return { folderId: 'unconfigured', entries: [] };
  }
  const targetId =
    !folderId || folderId === 'root' ? getDriveConfig().folderId : folderId;
  if (!targetId) {
    return { folderId: 'root', entries: [] };
  }
  return fetchFolderEntries(targetId);
}

export function getStoredLibraryIndex(): LibraryIndex | null {
  return readJsonCache<LibraryIndex>('library_index');
}

export function saveLibraryIndex(index: LibraryIndex): void {
  writeJsonCache('library_index', index);
}

const inFlightPaths = new Map<string, Promise<ResolvedItemPath | null>>();

// Résout le chemin complet d'un dossier, modèle ou sous-dossier jusqu'à la racine Drive
export async function resolveDriveItemPath(
  itemId: string
): Promise<ResolvedItemPath | null> {
  if (!isDriveConfigured() || !itemId || itemId === 'root' || itemId === 'favorites') {
    return null;
  }

  // 1. Vérifier d'abord dans l'index global en RAM/SSD (instantané, 0 appel Drive)
  const index = getStoredLibraryIndex();
  if (index) {
    const found = index.entries.find((e) => e.id === itemId);
    if (found) {
      const browseBreadcrumbs: Array<{ id: string; label: string }> = [
        { id: 'root', label: 'Accueil' },
      ];
      for (let i = 0; i < found.pathIds.length; i++) {
        browseBreadcrumbs.push({
          id: found.pathIds[i],
          label: found.pathLabels[i],
        });
      }
      return {
        id: found.id,
        name: found.displayName,
        isCategory: found.isCategory,
        pathIds: found.pathIds,
        pathLabels: found.pathLabels,
        browseFolderId: found.parentId || 'root',
        browseBreadcrumbs,
      };
    }
  }

  // 2. Vérifier le cache individuel de chemin
  const cacheKey = `path_${itemId}`;
  const cached = readJsonCache<ResolvedItemPath>(cacheKey);
  if (cached) {
    return cached;
  }

  const existing = inFlightPaths.get(itemId);
  if (existing) {
    return existing;
  }

  const promise = (async (): Promise<ResolvedItemPath | null> => {
    try {
      const rootFolderId = getDriveConfig().folderId;
      const drive = getDriveClient();

      const chain: Array<{
        id: string;
        rawName: string;
        displayName: string;
        isCategory: boolean;
      }> = [];

      let currentId: string | undefined = itemId;
      const visited = new Set<string>();

      for (let depth = 0; depth < 12 && currentId; depth++) {
        if (currentId === rootFolderId || visited.has(currentId)) break;
        visited.add(currentId);

        const idToFetch: string = currentId;
        const meta: { data: drive_v3.Schema$File } = await withDriveRetry(() =>
          drive.files.get({
            fileId: idToFetch,
            fields: 'id, name, parents',
            supportsAllDrives: true,
          })
        );

        const rawName = meta.data.name || idToFetch;
        const parsed = parseFolderName(rawName);
        chain.push({
          id: idToFetch,
          rawName,
          displayName: parsed.displayName,
          isCategory: parsed.isCategory,
        });

        currentId = meta.data.parents?.[0];
      }

      if (chain.length === 0) return null;

      // Inverser : du plus haut niveau (sous la racine) jusqu'à l'élément cible
      chain.reverse();
      const target = chain[chain.length - 1];
      const ancestors = chain.slice(0, -1);

      // Identifier le premier élément non-catégorie dans la chaîne : c'est le Modèle 3D principal
      const firstModelIdx = chain.findIndex((c) => !c.isCategory);
      let parentModel: BrowseEntry | undefined;
      let browseAncestors = ancestors;

      if (firstModelIdx >= 0 && firstModelIdx < chain.length - 1) {
        const modelNode = chain[firstModelIdx];
        const indexedModel = index?.entries.find((e) => e.id === modelNode.id);
        parentModel = {
          id: modelNode.id,
          rawName: modelNode.rawName,
          displayName: modelNode.displayName,
          isCategory: false,
          coverImageId: indexedModel?.coverImageId,
        };
        browseAncestors = chain.slice(0, firstModelIdx);
      }

      const browseBreadcrumbs: Array<{ id: string; label: string }> = [
        { id: 'root', label: 'Accueil' },
        ...browseAncestors.map((a) => ({ id: a.id, label: a.displayName })),
      ];

      const browseFolderId =
        browseAncestors.length > 0
          ? browseAncestors[browseAncestors.length - 1].id
          : 'root';

      const result: ResolvedItemPath = {
        id: target.id,
        name: target.displayName,
        isCategory: target.isCategory,
        pathIds: ancestors.map((a) => a.id),
        pathLabels: ancestors.map((a) => a.displayName),
        parentModel,
        browseFolderId,
        browseBreadcrumbs,
      };

      writeJsonCache(cacheKey, result);
      return result;
    } catch (err) {
      console.error('Erreur résolution chemin Drive:', err);
      return null;
    }
  })();

  inFlightPaths.set(itemId, promise);
  try {
    return await promise;
  } finally {
    inFlightPaths.delete(itemId);
  }
}
