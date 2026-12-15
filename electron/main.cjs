'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { createCadenceServer } = require('../src/main/server');

const smokeArg = process.argv.find((a) => a.startsWith('--smoke-test-out='));
const smokeTestOut = smokeArg ? smokeArg.slice('--smoke-test-out='.length) : null;

let mainWindow = null;
let serverInstance = null;

function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          }
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Reload Workspace',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow && mainWindow.reload()
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  let smokeDir = null;
  try {
    if (smokeTestOut) {
      smokeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-smoke-'));
      app.setPath('userData', smokeDir);
    }

    const dbPath = path.join(app.getPath('userData'), 'cadence.sqlite');
    serverInstance = createCadenceServer({
      host: '127.0.0.1',
      port: 0,
      dbPath
    });
    const info = await serverInstance.start();

    const iconPath = path.join(
      __dirname,
      process.platform === 'win32' ? '../build/icon.ico' : '../build/icon.png'
    );

    mainWindow = new BrowserWindow({
      width: 1360,
      height: 880,
      minWidth: 960,
      minHeight: 680,
      show: !smokeTestOut,
      icon: fs.existsSync(iconPath) ? iconPath : undefined,
      title: 'Cadence — Personal Finance & Paycheck Balancer',
      backgroundColor: '#f8f7f4',
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://') || url.startsWith('http://')) {
        shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    await mainWindow.loadURL(`http://127.0.0.1:${info.port}`);

    if (smokeTestOut) {
      const res = await fetch(`http://127.0.0.1:${info.port}/api/state`);
      const data = await res.json();
      const title = await mainWindow.webContents.executeJavaScript('document.title');
      fs.writeFileSync(
        smokeTestOut,
        JSON.stringify(
          {
            ok: true,
            electron: process.versions.electron,
            node: process.versions.node,
            title,
            onboarding: data?.settings?.onboarding_completed
          },
          null,
          2
        )
      );
      await serverInstance.close();
      app.exit(0);
    }
  } catch (err) {
    if (smokeTestOut) {
      try {
        fs.writeFileSync(
          smokeTestOut,
          JSON.stringify({ ok: false, error: err?.stack || err?.message || String(err) }, null, 2)
        );
      } catch {
        // ignore
      }
      app.exit(1);
    } else {
      dialog.showErrorBox('Cadence Finance Error', err?.stack || err?.message || String(err));
      app.quit();
    }
  }
}

const gotSingleInstanceLock = smokeTestOut ? true : app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    buildAppMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('window-all-closed', async () => {
    if (serverInstance) {
      await serverInstance.close();
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
