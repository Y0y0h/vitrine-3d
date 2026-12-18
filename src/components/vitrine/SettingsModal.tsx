'use client';

import { useEffect, useRef, useState } from 'react';
import { Settings, X, Upload, Download } from 'lucide-react';

interface SettingsModalProps {
  configured: boolean;
  onClose: () => void;
  onConfiguredSuccess: () => void;
}

export default function SettingsModal({
  configured,
  onClose,
  onConfiguredSuccess,
}: SettingsModalProps) {
  const [cfgClientEmail, setCfgClientEmail] = useState('');
  const [cfgPrivateKey, setCfgPrivateKey] = useState('');
  const [cfgFolderId, setCfgFolderId] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [configMessage, setConfigMessage] = useState('');
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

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

  // Exporter config.json pour le copier sur un autre ordinateur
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

  // Importer un fichier vitrine-stl-config.json depuis un autre PC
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

  return (
    <div
      onClick={() => configured && onClose()}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-zinc-900 border border-zinc-700 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-sky-400" />
            <h2 className="text-lg font-bold">
              Configuration Google Drive locale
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

        <p className="text-xs text-zinc-400 leading-relaxed">
          Ces identifiants sont stockés uniquement en local sur cet ordinateur.
          Pour installer l&apos;application sur un autre PC sans ressaisir tes
          clés, utilise le bouton <strong>Exporter</strong> puis{' '}
          <strong>Importer</strong>.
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
      </div>
    </div>
  );
}
