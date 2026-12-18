'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CacheStats, WarmCacheStatus } from '@/lib/cacheManager';
import type { CacheSubDir } from '@/lib/localConfig';
import { formatBytes } from '@/types/vitrine';
import {
  Settings,
  X,
  Upload,
  Download,
  Database,
  Trash2,
  RefreshCw,
  Loader2,
  Square,
  HardDrive,
  Search,
} from 'lucide-react';

interface SettingsModalProps {
  configured: boolean;
  initialTab?: 'drive' | 'cache';
  warmStatus: WarmCacheStatus | null;
  onStartIndexing: (options?: {
    includeThumbs?: boolean;
    forceRescan?: boolean;
  }) => Promise<void>;
  onCancelIndexing: () => Promise<void>;
  onCachePurged: () => void;
  onClose: () => void;
  onConfiguredSuccess: () => void;
}

export default function SettingsModal({
  configured,
  initialTab = 'drive',
  warmStatus,
  onStartIndexing,
  onCancelIndexing,
  onCachePurged,
  onClose,
  onConfiguredSuccess,
}: SettingsModalProps) {
  const [tab, setTab] = useState<'drive' | 'cache'>(
    configured ? initialTab : 'drive'
  );

  // Onglet Google Drive
  const [cfgClientEmail, setCfgClientEmail] = useState('');
  const [cfgPrivateKey, setCfgPrivateKey] = useState('');
  const [cfgFolderId, setCfgFolderId] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [configMessage, setConfigMessage] = useState('');
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  // Onglet Cache SSD
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [purgingTarget, setPurgingTarget] = useState<string | null>(null);

  const loadCacheStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const res = await fetch('/api/cache');
      if (res.ok) {
        const data: CacheStats = await res.json();
        setCacheStats(data);
      }
    } finally {
      setLoadingStats(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setCfgClientEmail(data.clientEmail || '');
        setCfgPrivateKey(data.privateKey || '');
        setCfgFolderId(data.folderId || '');
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (tab === 'cache') {
      void loadCacheStats();
    }
  }, [tab, loadCacheStats]);

  // Rafraîchit les stats de cache automatiquement quand une indexation se termine
  useEffect(() => {
    if (tab === 'cache' && warmStatus && !warmStatus.running && warmStatus.finishedAt) {
      void loadCacheStats();
    }
  }, [tab, warmStatus, loadCacheStats]);

  useEffect(() => {
    if (!configured) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [configured, onClose]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setConfigMessage('');
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientEmail: cfgClientEmail,
          privateKey: cfgPrivateKey,
          folderId: cfgFolderId,
        }),
      });
      if (res.ok) {
        onConfiguredSuccess();
      } else {
        const txt = await res.text();
        setConfigMessage(txt || 'Erreur lors de la sauvegarde.');
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleExportConfig = () => {
    const payload = JSON.stringify(
      {
        clientEmail: cfgClientEmail.trim(),
        privateKey: cfgPrivateKey.replace(/\\n/g, '\n').trim(),
        folderId: cfgFolderId.trim(),
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vitrine-stl-config.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportConfigFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(String(event.target?.result || '{}'));
        if (parsed.clientEmail) setCfgClientEmail(parsed.clientEmail);
        if (parsed.privateKey) setCfgPrivateKey(parsed.privateKey);
        if (parsed.folderId) setCfgFolderId(parsed.folderId);
        setConfigMessage(
          'Fichier importé ! Clique sur « Enregistrer et connecter ».'
        );
      } catch {
        setConfigMessage('Fichier JSON invalide.');
      }
    };
    reader.readAsText(file);
  };

  const handlePurge = async (targets: CacheSubDir[], label: string) => {
    setPurgingTarget(label);
    try {
      const res = await fetch('/api/cache', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targets }),
      });
      if (res.ok) {
        const next: CacheStats = await res.json();
        setCacheStats(next);
        onCachePurged();
      }
    } finally {
      setPurgingTarget(null);
    }
  };

  const cacheBuckets: Array<{
    key: CacheSubDir;
    label: string;
    desc: string;
  }> = [
    {
      key: 'thumbs',
      label: 'Miniatures',
      desc: 'Aperçus WebP des cartes de la grille',
    },
    {
      key: 'images',
      label: 'Images HD',
      desc: 'Photos grand format de la modale',
    },
    {
      key: 'stl',
      label: 'Modèles 3D (STL / LYS)',
      desc: 'Fichiers 3D mis en cache après ouverture',
    },
    {
      key: 'json',
      label: 'Index & Arborescences JSON',
      desc: 'Structure des dossiers et index de recherche globale',
    },
  ];

  const progressPercent = warmStatus?.running
    ? warmStatus.phase === 'thumbs' && warmStatus.totalThumbs > 0
      ? Math.round((warmStatus.cachedThumbs / warmStatus.totalThumbs) * 100)
      : warmStatus.queuedFolders > 0
      ? Math.min(
          99,
          Math.round((warmStatus.scannedFolders / warmStatus.queuedFolders) * 100)
        )
      : 10
    : 0;

  return (
    <div
      onClick={() => configured && onClose()}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-zinc-900 border border-zinc-700 rounded-2xl max-w-xl w-full p-6 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {tab === 'cache' ? (
              <Database className="w-5 h-5 text-sky-400" />
            ) : (
              <Settings className="w-5 h-5 text-sky-400" />
            )}
            <h2 className="text-lg font-bold">
              {tab === 'cache'
                ? 'Cache local SSD & Index global'
                : 'Configuration Google Drive locale'}
            </h2>
          </div>
          {configured && (
            <button
              onClick={onClose}
              className="p-1.5 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-zinc-300"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Onglets Paramètres */}
        {configured && (
          <div className="flex gap-2 border-b border-zinc-800 pb-3">
            <button
              type="button"
              onClick={() => setTab('drive')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition ${
                tab === 'drive'
                  ? 'bg-sky-500 text-zinc-950 font-semibold'
                  : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              Google Drive
            </button>
            <button
              type="button"
              onClick={() => setTab('cache')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition ${
                tab === 'cache'
                  ? 'bg-sky-500 text-zinc-950 font-semibold'
                  : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              Cache SSD &amp; Indexation
            </button>
          </div>
        )}

        {tab === 'drive' ? (
          <>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Ces identifiants sont stockés uniquement en local sur cet
              ordinateur. Pour installer l&apos;application sur un autre PC sans
              ressaisir tes clés, utilise le bouton <strong>Exporter</strong>{' '}
              puis <strong>Importer</strong>.
            </p>

            {/* Boutons Import / Export JSON */}
            <div className="flex items-center gap-2">
              <input
                ref={importFileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportConfigFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => importFileInputRef.current?.click()}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-xl text-xs font-medium text-zinc-200 transition"
              >
                <Upload className="w-3.5 h-3.5 text-sky-400" />
                Importer config (.json)
              </button>

              <button
                type="button"
                disabled={!cfgClientEmail || !cfgPrivateKey || !cfgFolderId}
                onClick={handleExportConfig}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-xl text-xs font-medium text-zinc-200 transition disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                Exporter config (.json)
              </button>
            </div>

            <form onSubmit={handleSaveConfig} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Google Client Email (Compte de service)
                </label>
                <input
                  type="email"
                  required
                  value={cfgClientEmail}
                  onChange={(e) => setCfgClientEmail(e.target.value)}
                  placeholder="...@...iam.gserviceaccount.com"
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-700 rounded-xl text-xs focus:outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  ID du dossier racine Google Drive
                </label>
                <input
                  type="text"
                  required
                  value={cfgFolderId}
                  onChange={(e) => setCfgFolderId(e.target.value)}
                  placeholder="1AbCdEfGhIjKlMnOpQrStUvWxYz..."
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-700 rounded-xl text-xs focus:outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Google Private Key
                </label>
                <textarea
                  required
                  rows={4}
                  value={cfgPrivateKey}
                  onChange={(e) => setCfgPrivateKey(e.target.value)}
                  placeholder="-----BEGIN PRIVATE KEY-----..."
                  className="w-full px-3 py-2 bg-zinc-950 border border-zinc-700 rounded-xl text-xs font-mono focus:outline-none focus:border-sky-500"
                />
              </div>

              {configMessage && (
                <p className="text-xs text-amber-300">{configMessage}</p>
              )}

              <button
                type="submit"
                disabled={savingConfig}
                className="w-full py-2.5 bg-sky-500 hover:bg-sky-400 text-zinc-950 font-semibold rounded-xl text-sm transition disabled:opacity-50"
              >
                {savingConfig
                  ? 'Connexion en cours...'
                  : 'Enregistrer et connecter'}
              </button>
            </form>
          </>
        ) : (
          <div className="space-y-4">
            {/* Section Indexation globale & Pré-cache */}
            <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                    <Search className="w-3.5 h-3.5 text-sky-400" />
                    Indexation globale &amp; Pré-cache
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {cacheStats?.index.exists
                      ? `${cacheStats.index.modelsCount} modèles et ${cacheStats.index.categoriesCount} rubriques indexés.`
                      : 'Lance une indexation pour activer la recherche globale et les pastilles vertes sur toute la collection.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadCacheStats()}
                  disabled={loadingStats}
                  title="Recalculer l'espace disque"
                  className="p-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-zinc-200 transition"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`}
                  />
                </button>
              </div>

              {warmStatus?.running ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-sky-300">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {warmStatus.phase === 'thumbs'
                        ? `Pré-cache miniatures (${warmStatus.cachedThumbs} / ${warmStatus.totalThumbs})...`
                        : `Scan des dossiers (${warmStatus.scannedFolders} dossiers, ${warmStatus.indexedEntries} éléments)...`}
                    </span>
                    <span className="font-mono">{progressPercent}%</span>
                  </div>
                  <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-sky-400 transition-all duration-300"
                      style={{ width: `${Math.max(5, progressPercent)}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void onCancelIndexing()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-500/15 hover:bg-red-500/25 text-red-300 rounded-lg text-xs font-medium transition"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Arrêter
                  </button>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void onStartIndexing({
                        includeThumbs: false,
                        forceRescan: false,
                      })
                    }
                    className="flex-1 py-2 px-3 bg-sky-500 hover:bg-sky-400 text-zinc-950 font-semibold rounded-xl text-xs transition"
                  >
                    Indexer la bibliothèque (rapide)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onStartIndexing({
                        includeThumbs: true,
                        forceRescan: false,
                      })
                    }
                    className="flex-1 py-2 px-3 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 font-medium rounded-xl text-xs transition"
                  >
                    Indexer + Pré-cacher miniatures
                  </button>
                </div>
              )}

              {warmStatus?.error && (
                <p className="text-xs text-red-400">{warmStatus.error}</p>
              )}
            </div>

            {/* Détail de l'occupation SSD par dossier */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
                  <HardDrive className="w-4 h-4 text-emerald-400" />
                  Espace utilisé sur SSD
                </span>
                <span className="font-mono text-emerald-300 font-semibold">
                  {cacheStats
                    ? `${formatBytes(cacheStats.totalBytes)} (${cacheStats.totalFiles} fichiers)`
                    : 'Calcul...'}
                </span>
              </div>

              <div className="space-y-2">
                {cacheBuckets.map((bucket) => {
                  const stat = cacheStats?.[bucket.key];
                  const isPurging = purgingTarget === bucket.key;
                  return (
                    <div
                      key={bucket.key}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-950 border border-zinc-800"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-200">
                          {bucket.label}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {bucket.desc}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-right">
                          <p className="text-xs font-mono text-zinc-200">
                            {stat ? formatBytes(stat.bytes) : '—'}
                          </p>
                          <p className="text-[10px] text-zinc-500">
                            {stat ? `${stat.files} fich.` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={
                            isPurging || !stat || stat.files === 0
                          }
                          onClick={() =>
                            void handlePurge([bucket.key], bucket.key)
                          }
                          title={`Vider ${bucket.label}`}
                          className="p-2 rounded-lg bg-zinc-900 hover:bg-red-500/20 text-zinc-400 hover:text-red-300 border border-zinc-800 transition disabled:opacity-40"
                        >
                          {isPurging ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={
                  purgingTarget === 'all' ||
                  !cacheStats ||
                  cacheStats.totalFiles === 0
                }
                onClick={() =>
                  void handlePurge(
                    ['thumbs', 'images', 'stl', 'json'],
                    'all'
                  )
                }
                className="w-full py-2 px-3 bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 font-semibold rounded-xl text-xs transition disabled:opacity-40"
              >
                {purgingTarget === 'all'
                  ? 'Purge complète en cours...'
                  : 'Vider tout le cache local SSD'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
