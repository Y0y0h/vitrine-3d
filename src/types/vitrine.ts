import type { BrowseEntry, DriveItem, FolderNode } from '@/lib/drive';
import type { FavoriteItem } from '@/lib/userData';

export const ITEMS_PER_PAGE = 48;

export interface BreadcrumbItem {
  id: string;
  label: string;
}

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

export function findFirstStl(nodes: FolderNode[]): DriveItem | undefined {
  for (const node of nodes) {
    const directStl = node.files.find((f) => f.isStl);
    if (directStl) return directStl;
    const subStl = findFirstStl(node.subFolders);
    if (subStl) return subStl;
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
