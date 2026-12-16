const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn } = require('child_process');
const fs = require('fs');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  try {
    const fallbackPath = path.join(
      process.resourcesPath,
      'standalone',
      'node_modules',
      'electron-updater'
    );
    ({ autoUpdater } = require(fallbackPath));
  } catch (err) {
    console.warn('electron-updater non disponible:', err.message);
  }
}

let mainWindow = null;
let serverProcess = null;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function waitForServer(url, timeoutMs = 25000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      http
        .get(url, (res) => {
          res.resume();
          resolve();
        })
        .on('error', () => {
          if (Date.now() - start > timeoutMs) {
            reject(new Error('Délai de démarrage du serveur local dépassé (25s)'));
          } else {
            setTimeout(check, 250);
          }
        });
    };
    check();
  });
}

async function startNextStandaloneServer() {
  const isDev = !app.isPackaged;
  if (isDev) {
    return 'http://127.0.0.1:3000';
  }

  const port = await getFreePort();
  const standaloneDir = path.join(process.resourcesPath, 'standalone');
  const serverScript = path.join(standaloneDir, 'server.js');
  const logFile = path.join(app.getPath('userData'), 'server.log');
  fs.writeFileSync(logFile, `--- Démarrage ${new Date().toISOString()} ---\n`);

  let serverLogs = '';

  serverProcess = spawn(process.execPath, [serverScript], {
    cwd: standaloneDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      PORT: String(port),
      HOSTNAME: '127.0.0.1',
      VITRINE_USER_DATA_DIR: app.getPath('userData'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProcess.stdout.on('data', (chunk) => {
    const txt = chunk.toString();
    serverLogs += txt;
    fs.appendFileSync(logFile, txt);
  });
  serverProcess.stderr.on('data', (chunk) => {
    const txt = chunk.toString();
    serverLogs += txt;
    fs.appendFileSync(logFile, txt);
  });

  serverProcess.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error('Serveur Next.js arrêté avec le code:', code, serverLogs);
    }
  });

  const localUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForServer(localUrl, 25000);
  } catch (err) {
    throw new Error(`${err.message}\n\nLogs serveur:\n${serverLogs.slice(-800)}`);
  }
  return localUrl;
}

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:status', payload);
  }
}

function setupAutoUpdater() {
  ipcMain.handle('app:get-version', () => app.getVersion());

  if (!autoUpdater) {
    ipcMain.handle('updater:check', () => {
      sendUpdateStatus({
        status: 'error',
        message: 'Module electron-updater introuvable dans le build.',
      });
    });
    ipcMain.handle('updater:download', () => {});
    ipcMain.handle('updater:install', () => {});
    return;
  }

  autoUpdater.setFeedURL({
    provider: 'github',
    owner: 'Y0y0h',
    repo: 'vitrine-3d',
  });

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ status: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({ status: 'available', version: info.version });
  });

  autoUpdater.on('update-not-available', () => {
    sendUpdateStatus({ status: 'not-available' });
  });

  autoUpdater.on('download-progress', (progress) => {
    sendUpdateStatus({
      status: 'downloading',
      percent: progress.percent,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateStatus({ status: 'downloaded', version: info.version });
  });

  autoUpdater.on('error', (err) => {
    console.error('Erreur autoUpdater:', err);
    sendUpdateStatus({
      status: 'error',
      message: err?.message || 'Erreur inconnue lors de la vérification',
    });
  });

 ipcMain.handle('updater:check', async () => {
    if (!app.isPackaged) {
      sendUpdateStatus({ status: 'not-available' });
      return;
    }
    sendUpdateStatus({ status: 'checking' });
    try {
      const result = await autoUpdater.checkForUpdates();
      if (!result || !result.updateInfo || result.updateInfo.version === app.getVersion()) {
        sendUpdateStatus({ status: 'not-available' });
      }
    } catch (err) {
      sendUpdateStatus({
        status: 'error',
        message: err?.message || 'Erreur lors de la vérification GitHub',
      });
    }
  });
  
  ipcMain.handle('updater:download', async () => {
    if (app.isPackaged) {
      await autoUpdater.downloadUpdate();
    }
  });

  ipcMain.handle('updater:install', () => {
    if (app.isPackaged) {
      autoUpdater.quitAndInstall();
    }
  });
}

async function createWindow() {
  process.env.VITRINE_USER_DATA_DIR = app.getPath('userData');

  // 1. On crée et affiche IMMÉDIATEMENT la fenêtre avec un écran de démarrage
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 680,
    title: 'Ma Vitrine STL & Images',
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const loadingHtml = `
    <!DOCTYPE html>
    <html>
      <body style="margin:0;background:#09090b;color:#e4e4e7;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;gap:14px;">
        <div style="width:36px;height:36px;border:3px solid #27272a;border-top-color:#38bdf8;border-radius:50%;animation:spin 0.8s linear infinite;"></div>
        <div style="font-size:15px;font-weight:600;">Démarrage de Ma Vitrine STL...</div>
        <div style="font-size:12px;color:#71717a;">Initialisation du serveur local</div>
        <style>@keyframes spin{to{transform:rotate(360deg)}}</style>
      </body>
    </html>
  `;
  await mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(loadingHtml)}`);

  // Téléchargement direct dans le dossier Téléchargements sans bloquer
  mainWindow.webContents.session.on('will-download', (_event, item) => {
    const downloadsDir = app.getPath('downloads');
    const fileName = item.getFilename();
    item.setSavePath(path.join(downloadsDir, fileName));
  });

  // Ouverture propre des PDF (target="_blank") dans une fenêtre dédiée
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1100,
          height: 850,
          autoHideMenuBar: true,
          backgroundColor: '#09090b',
        },
      };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // 2. On démarre le serveur Next.js local et on charge l'application
  try {
    const appUrl = await startNextStandaloneServer();
    await mainWindow.loadURL(appUrl);

    if (app.isPackaged && autoUpdater) {
      setTimeout(() => {
        autoUpdater.checkForUpdates().catch(() => {});
      }, 4000);
    }
  } catch (err) {
    const errorHtml = `
      <!DOCTYPE html>
      <html>
        <body style="margin:0;background:#09090b;color:#fca5a5;font-family:monospace;padding:32px;white-space:pre-wrap;">
          <h2 style="color:#f87171;">Erreur au démarrage du serveur local</h2>
          <p>${String(err.message || err).replace(/</g, '&lt;')}</p>
        </body>
      </html>
    `;
    await mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(errorHtml)}`);
  }
}

app.whenReady().then(() => {
  setupAutoUpdater();
  createWindow();
});

app.on('before-quit', () => {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill();
  }
});

app.on('window-all-closed', () => {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});