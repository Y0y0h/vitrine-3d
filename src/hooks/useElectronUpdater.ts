'use client';

import { useEffect, useState } from 'react';
import type { UpdateStatus } from '@/types/vitrine';

export function useElectronUpdater() {
  const [isElectron, setIsElectron] = useState(false);
  const [appVersion, setAppVersion] = useState<string>('');
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>('idle');
  const [availableVersion, setAvailableVersion] = useState<string>('');
  const [downloadPercent, setDownloadPercent] = useState<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.electronApp) return;

    setIsElectron(true);
    window.electronApp.getVersion().then(setAppVersion).catch(() => {});

    let upToDateTimer: ReturnType<typeof setTimeout> | null = null;

    const unsubscribe = window.electronApp.onUpdateStatus((payload) => {
      if (upToDateTimer) {
        clearTimeout(upToDateTimer);
        upToDateTimer = null;
      }

      if (payload.status === 'checking') {
        setUpdateStatus('checking');
      } else if (payload.status === 'available') {
        setUpdateStatus('available');
        if (payload.version) setAvailableVersion(payload.version);
      } else if (payload.status === 'downloading') {
        setUpdateStatus('downloading');
        setDownloadPercent(Math.round(payload.percent || 0));
      } else if (payload.status === 'downloaded') {
        setUpdateStatus('downloaded');
        if (payload.version) {
          setAvailableVersion(payload.version);
        }
      } else if (payload.status === 'not-available') {
        setUpdateStatus('up-to-date');
        upToDateTimer = setTimeout(() => setUpdateStatus('idle'), 5000);
      } else if (payload.status === 'error') {
        setUpdateStatus('idle');
        alert(
          `Vérification MàJ : ${payload.message || 'Impossible de joindre GitHub'}`
        );
      }
    });

    return () => {
      if (upToDateTimer) clearTimeout(upToDateTimer);
      unsubscribe();
    };
  }, []);

  const checkForUpdates = () => {
    window.electronApp?.checkForUpdates();
  };

  const downloadUpdate = () => {
    window.electronApp?.downloadUpdate();
  };

  const installUpdate = () => {
    window.electronApp?.installUpdate();
  };

  return {
    isElectron,
    appVersion,
    updateStatus,
    availableVersion,
    downloadPercent,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
  };
}
