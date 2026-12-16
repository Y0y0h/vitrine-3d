import fs from 'fs';
import path from 'path';
import os from 'os';

export interface DriveAppConfig {
  clientEmail: string;
  privateKey: string;
  folderId: string;
}

// Dossier de données persistantes de l'application sur le PC (%APPDATA%\vitrine-stl sur Windows)
export function getAppDataDir(): string {
  if (process.env.VITRINE_USER_DATA_DIR) {
    return process.env.VITRINE_USER_DATA_DIR;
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
  return dir;
}

export function getCacheDir(subDir: 'json' | 'thumbs' | 'stl'): string {
  const dir = path.join(getAppDataDir(), 'cache', subDir);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getConfigFilePath(): string {
  return path.join(getAppDataDir(), 'config.json');
}

// Lit la configuration depuis config.json (prioritaire) ou .env.local (repli)
export function getDriveConfig(): DriveAppConfig {
  try {
    const filePath = getConfigFilePath();
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<DriveAppConfig>;
      if (parsed.clientEmail && parsed.privateKey && parsed.folderId) {
        return {
          clientEmail: parsed.clientEmail.trim(),
          privateKey: parsed.privateKey.replace(/\\n/g, '\n').trim(),
          folderId: parsed.folderId.trim(),
        };
      }
    }
  } catch (err) {
    console.error('Erreur lecture config.json:', err);
  }

  return {
    clientEmail: (process.env.GOOGLE_CLIENT_EMAIL || '').trim(),
    privateKey: (process.env.GOOGLE_PRIVATE_KEY || '')
      .replace(/\\n/g, '\n')
      .trim(),
    folderId: (process.env.GOOGLE_DRIVE_FOLDER_ID || '').trim(),
  };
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
}

// --- Utilitaires de Cache Disque JSON (arborescences Drive) ---

export function readJsonCache<T>(key: string): T | null {
  try {
    const safeKey = key.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = path.join(getCacheDir('json'), `${safeKey}.json`);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeJsonCache<T>(key: string, data: T): void {
  try {
    const safeKey = key.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = path.join(getCacheDir('json'), `${safeKey}.json`);
    fs.writeFileSync(filePath, JSON.stringify(data), 'utf-8');
  } catch (err) {
    console.error('Erreur écriture cache JSON:', err);
  }
}

export function clearJsonCache(): void {
  try {
    const dir = getCacheDir('json');
    for (const file of fs.readdirSync(dir)) {
      fs.unlinkSync(path.join(dir, file));
    }
  } catch (err) {
    console.error('Erreur purge cache JSON:', err);
  }
}