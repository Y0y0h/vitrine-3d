import fs from 'fs';
import path from 'path';
import os from 'os';

export interface DriveAppConfig {
  clientEmail: string;
  privateKey: string;
  folderId: string;
}

export type CacheSubDir = 'json' | 'thumbs' | 'stl' | 'images';

// Caches en mémoire (RAM) pour éviter des accès disque synchrones répétés
let cachedAppDataDir: string | null = null;
const cachedSubDirs = new Map<CacheSubDir, string>();
let cachedDriveConfig: DriveAppConfig | null = null;
let driveConfigVersion = 0;
const jsonMemoryCache = new Map<string, unknown>();

export function getDriveConfigVersion(): number {
  return driveConfigVersion;
}

// Dossier de données persistantes de l'application sur le PC (%APPDATA%\vitrine-stl sur Windows)
export function getAppDataDir(): string {
  if (cachedAppDataDir) {
    return cachedAppDataDir;
  }
  if (process.env.VITRINE_USER_DATA_DIR) {
    if (!fs.existsSync(process.env.VITRINE_USER_DATA_DIR)) {
      fs.mkdirSync(process.env.VITRINE_USER_DATA_DIR, { recursive: true });
    }
    cachedAppDataDir = process.env.VITRINE_USER_DATA_DIR;
    return cachedAppDataDir;
  }
  const baseDir =
    process.env.APPDATA ||
    (process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library', 'Application Support')
      : path.join(os.homedir(), '.config'));
  const dir = path.join(baseDir, 'vitrine-stl');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  cachedAppDataDir = dir;
  return dir;
}

export function getCacheDir(subDir: CacheSubDir): string {
  const existing = cachedSubDirs.get(subDir);
  if (existing) {
    return existing;
  }
  const dir = path.join(getAppDataDir(), 'cache', subDir);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  cachedSubDirs.set(subDir, dir);
  return dir;
}

function getConfigFilePath(): string {
  return path.join(getAppDataDir(), 'config.json');
}

// Lit la configuration depuis RAM -> config.json (prioritaire) ou .env.local (repli)
export function getDriveConfig(): DriveAppConfig {
  if (cachedDriveConfig) {
    return cachedDriveConfig;
  }

  try {
    const filePath = getConfigFilePath();
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<DriveAppConfig>;
      if (parsed.clientEmail && parsed.privateKey && parsed.folderId) {
        cachedDriveConfig = {
          clientEmail: parsed.clientEmail.trim(),
          privateKey: parsed.privateKey.replace(/\\n/g, '\n').trim(),
          folderId: parsed.folderId.trim(),
        };
        return cachedDriveConfig;
      }
    }
  } catch (err) {
    console.error('Erreur lecture config.json:', err);
  }

  cachedDriveConfig = {
    clientEmail: (process.env.GOOGLE_CLIENT_EMAIL || '').trim(),
    privateKey: (process.env.GOOGLE_PRIVATE_KEY || '')
      .replace(/\\n/g, '\n')
      .trim(),
    folderId: (process.env.GOOGLE_DRIVE_FOLDER_ID || '').trim(),
  };
  return cachedDriveConfig;
}

export function isDriveConfigured(): boolean {
  const cfg = getDriveConfig();
  return Boolean(cfg.clientEmail && cfg.privateKey && cfg.folderId);
}

export function saveDriveConfig(config: DriveAppConfig): void {
  const filePath = getConfigFilePath();
  const normalized: DriveAppConfig = {
    clientEmail: config.clientEmail.trim(),
    privateKey: config.privateKey.replace(/\\n/g, '\n').trim(),
    folderId: config.folderId.trim(),
  };
  fs.writeFileSync(filePath, JSON.stringify(normalized, null, 2), 'utf-8');
  cachedDriveConfig = normalized;
  driveConfigVersion += 1;
}

// --- Utilitaires de Cache RAM + Disque SSD JSON (arborescences Drive) ---

function toSafeCacheKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function readJsonCache<T>(key: string): T | null {
  const safeKey = toSafeCacheKey(key);
  if (jsonMemoryCache.has(safeKey)) {
    return jsonMemoryCache.get(safeKey) as T;
  }

  try {
    const filePath = path.join(getCacheDir('json'), `${safeKey}.json`);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as T;
    jsonMemoryCache.set(safeKey, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function writeJsonCache<T>(key: string, data: T): void {
  const safeKey = toSafeCacheKey(key);
  jsonMemoryCache.set(safeKey, data);

  try {
    const dir = getCacheDir('json');
    const filePath = path.join(dir, `${safeKey}.json`);
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.error('Erreur écriture cache JSON:', err);
  }
}

export function clearJsonCache(): void {
  jsonMemoryCache.clear();
  try {
    const dir = getCacheDir('json');
    for (const file of fs.readdirSync(dir)) {
      try {
        fs.unlinkSync(path.join(dir, file));
      } catch {
        // ignorer un fichier verrouillé temporairement
      }
    }
  } catch (err) {
    console.error('Erreur purge cache JSON:', err);
  }
}
