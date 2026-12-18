import type { BrowseEntry, DriveItem, FolderNode } from '@/lib/drive';
import type { FavoriteItem } from '@/lib/userData';

export const ITEMS_PER_PAGE = 48;

export interface BreadcrumbItem {
  id: string;
  label: string;
}

export type SearchScope = 'folder' | 'global';

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'up-to-date';

export interface ElectronUpdatePayload {
  status:
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'error';
  version?: string;
  percent?: number;
  message?: string;
}

export interface ElectronAppBridge {
  getVersion: () => Promise<string>;
  checkForUpdates: () => Promise<void>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
  onUpdateStatus: (
    callback: (payload: ElectronUpdatePayload) => void
  ) => () => void;
}

declare global {
  interface Window {
    electronApp?: ElectronAppBridge;
  }
}

export function getTodayISO(): string {
  return new Date().toISOString().split('T')[0];
}

export function formatDisplayDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return y && m && d ? `${d}/${m}/${y}` : isoDate;
}

export function formatSize(bytes?: string): string {
  if (!bytes) return '';
  const n = Number(bytes);
  if (Number.isNaN(n)) return '';
  const mb = n / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} Mo` : `${(n / 1024).toFixed(0)} Ko`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 Ko';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} Go`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

export function findFirstStl(nodes: FolderNode[]): DriveItem | undefined {
  for (const node of nodes) {
    const directStl = node.files.find((f) => f.isStl);
    if (directStl) return directStl;
    const subStl = findFirstStl(node.subFolders);
    if (subStl) return subStl;
  }
  return undefined;
}

export function findFirst3dFile(nodes: FolderNode[]): DriveItem | undefined {
  const stl = findFirstStl(nodes);
  if (stl) return stl;
  for (const node of nodes) {
    const directLys = node.files.find(
      (f) => f.isLys || f.name.toLowerCase().endsWith('.lys')
    );
    if (directLys) return directLys;
    const subLys = findFirst3dFile(node.subFolders);
    if (subLys) return subLys;
  }
  return undefined;
}

export function favoritesToBrowseEntries(
  favorites: FavoriteItem[]
): BrowseEntry[] {
  return favorites.map((fav) => ({
    id: fav.id,
    rawName: fav.name,
    displayName: fav.name,
    isCategory: false,
    coverImageId: fav.coverImageId,
  }));
}
