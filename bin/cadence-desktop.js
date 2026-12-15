#!/usr/bin/env node
'use strict';

const nodeMajor = Number(String(process.versions.node || '0').split('.')[0]);
if (!Number.isFinite(nodeMajor) || nodeMajor < 22) {
  console.error(
    `Cadence Finance requires Node.js 22 or newer (detected ${process.version}).\n` +
      'Download the latest LTS installer from https://nodejs.org/ and run again.'
  );
  process.exit(1);
}

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { createCadenceServer } = require('../src/main/server');

function getDefaultDataDir() {
  const platform = process.platform;
  if (platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'CadenceFinance');
  }
  if (platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'CadenceFinance');
  }
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'cadence-finance');
}

function findDesktopBrowser() {
  if (process.platform === 'linux') {
    const candidates = [
      'google-chrome',
      'google-chrome-stable',
      'chromium',
      'chromium-browser',
      'brave-browser',
      'microsoft-edge'
    ];
    for (const cmd of candidates) {
      try {
        const resolved = execFileSync('which', [cmd], { encoding: 'utf8' }).trim();
        if (resolved) return resolved;
      } catch {
        // continue
      }
    }
    if (fs.existsSync('/snap/bin/chromium')) return '/snap/bin/chromium';
  } else if (process.platform === 'darwin') {
    const macApps = [
      'Google Chrome.app/Contents/MacOS/Google Chrome',
      'Brave Browser.app/Contents/MacOS/Brave Browser',
      'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      'Chromium.app/Contents/MacOS/Chromium'
    ];
    const roots = ['/Applications', path.join(os.homedir(), 'Applications')];
    for (const root of roots) {
      for (const rel of macApps) {
        const full = path.join(root, rel);
        if (fs.existsSync(full)) return full;
      }
    }
  } else if (process.platform === 'win32') {
    const bases = [
      process.env.LOCALAPPDATA,
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)']
    ].filter(Boolean);
    const winApps = [
      'Google/Chrome/Application/chrome.exe',
      'BraveSoftware/Brave-Browser/Application/brave.exe',
      'Microsoft/Edge/Application/msedge.exe'
    ];
    for (const base of bases) {
      for (const rel of winApps) {
        const full = path.join(base, rel);
        if (fs.existsSync(full)) return full;
      }
    }
  }
  return null;
}

function openSystemDefaultBrowser(url) {
  try {
    if (process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
    } else if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref();
    } else {
      spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
    }
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const dataDir = getDefaultDataDir();
  const dbPath = path.join(dataDir, 'cadence.sqlite');
  const profileDir = path.join(dataDir, 'desktop-profile');
  fs.mkdirSync(profileDir, { recursive: true });

  const srv = createCadenceServer({
    host: '127.0.0.1',
    port: 0,
    dbPath
  });
  const info = await srv.start();
  const appUrl = `http://127.0.0.1:${info.port}`;
  console.log(`Cadence Finance desktop backend ready at ${appUrl}`);
  console.log(`Local SQLite ledger: ${info.dbPath}`);

  const browserBin = findDesktopBrowser();
  if (!browserBin) {
    console.log('Opening Cadence Finance in your default browser...');
    if (!openSystemDefaultBrowser(appUrl)) {
      console.log(`Open ${appUrl} in any browser.`);
    }
    console.log('Keep this window open while using Cadence (press Ctrl+C to stop).');
    const cleanFallback = async () => {
      await srv.close();
      process.exit(0);
    };
    process.on('SIGINT', cleanFallback);
    process.on('SIGTERM', cleanFallback);
    return;
  }

  const args = [
    `--app=${appUrl}`,
    '--window-size=1360,880',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--class=CadenceFinance'
  ];

  const launchedAt = Date.now();
  const child = spawn(browserBin, args, { stdio: 'ignore' });
  child.on('exit', async () => {
    // Handle Edge Startup Boost / existing browser broker handoff where launcher exits immediately
    if (Date.now() - launchedAt < 2500) {
      console.log('Desktop window opened via existing browser process.');
      console.log('Keep this terminal open while using Cadence (press Ctrl+C when finished).');
      return;
    }
    await srv.close();
    process.exit(0);
  });

  const cleanExit = async () => {
    try {
      child.kill();
    } catch {
      // ignore
    }
    await srv.close();
    process.exit(0);
  };
  process.on('SIGINT', cleanExit);
  process.on('SIGTERM', cleanExit);
}

main().catch((err) => {
  console.error('Failed to launch Cadence Finance desktop app:', err);
  process.exit(1);
});
