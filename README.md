# Cadence Finance

**Cadence** is a local-first personal finance and paycheck-balancing desktop application. All data lives on your machine inside a local SQLite database with integer-cent financial accounting and zero cloud dependencies.

## Native Windows Installer (No Node.js Needed)

Download **`Cadence-Finance-Setup-1.0.0-x64.exe`** (full installer wizard with Start Menu/Desktop shortcuts) or **`Cadence-Finance-Portable-1.0.0-x64.exe`** (zero-install standalone executable) from the **Releases** page and double-click to run.

## Quick Start from Source (Windows / macOS / Linux)

Requires **Node.js 22+** (`https://nodejs.org/`). Uses Node's built-in `node:sqlite`, so **no `npm install` is needed** to run from source!

- **Windows:** Double-click `launch-windows.bat` (or run `npm start` in Terminal/PowerShell).
- **macOS:** Double-click `launch-macos.command` (or run `npm start` in Terminal). If macOS asks on first run, right-click `launch-macos.command` → **Open**.
- **Linux:** Run `./launch-linux.sh` or `npm start` (or use `CadenceFinance.desktop`).

Your SQLite ledger is automatically stored in your OS application data directory (`%APPDATA%\CadenceFinance` on Windows, `~/Library/Application Support/CadenceFinance` on macOS, `~/.local/share/cadence-finance` on Linux).

### Optional Electron Native Installer

If you want to build a standalone `.exe`, `.dmg`, or `.AppImage`/`.deb` installer:

```bash
npm install
npm run electron        # run inside Electron
npm run electron:build  # build OS installer into dist/
```

## Features

- **Paycheck-First Onboarding Flow**: Opens straight into setting your paycheck frequency (weekly, every 2 weeks, twice a month, monthly, quarterly, yearly) and net amount, followed by adding one-time or recurring costs with flexible frequency schedules.
- **Per-Paycheck Balancing**: Automatically converts irregular bills (quarterly insurance, yearly renewals, weekly groceries, custom *every N days/weeks/months* intervals) into exact per-paycheck reserve shares so you always know your true **Safe-to-Spend** allowance.
- **Multi-Format Bank Transaction Import**: Drag-and-drop or upload `.csv`, `.tsv`, `.ofx`, `.qfx`, or `.json` bank statements with automatic column mapping, split Debit/Credit support, sign inversion toggle for credit cards, and SHA-256/`FITID` duplicate prevention.
- **Recurring Charge Detector**: Scans imported bank transactions to surface unbudgeted subscriptions and recurring bills for 1-click promotion.
- **90-Day Daily Cashflow Runway**: Interactive high-DPI canvas chart plotting daily balance peaks and troughs with low-balance safety buffer alerts.
- **3-Paycheck Bonus Month Detector & 50/30/20 Health**: Spots upcoming 3-paycheck (bi-weekly) or 5-paycheck (weekly) months and breaks down essential vs. flexible spending.
- **Savings Buckets & What-If Simulator**: Model hypothetical future purchases, recurring payments, or pay raises against your live 90-day runway before committing them.
- **Portable Backups**: Export and restore full JSON workspace snapshots or CSV transaction ledgers at any time.

## Running Tests

```bash
npm test
# or:
node --no-warnings --test tests/*.test.js
```
