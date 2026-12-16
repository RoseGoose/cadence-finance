'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const {
  todayISO,
  isValidISODate,
  addDaysISO,
  nextWeekdayISO,
  getNextOccurrenceAfter,
  occurrencesPerYear,
  VALID_FREQUENCIES,
  VALID_INTERVAL_UNITS
} = require('../core/frequencies');
const { computeDebtPayoffPlan } = require('../core/debt');
const { buildFinancialSnapshot } = require('../core/forecast');
const {
  DEFAULT_CATEGORY_RULES,
  categorizeDescription,
  detectRecurringCharges
} = require('../core/importers');

function plainRow(row) {
  return row ? { ...row } : null;
}

function plainRows(rows) {
  return Array.isArray(rows) ? rows.map((r) => ({ ...r })) : [];
}

function escapeCSVCell(val) {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

class CadenceDB {
  constructor(dbPath) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this._init();
  }

  _init() {
    try {
      this.db.exec('PRAGMA journal_mode = WAL;');
    } catch {
      this.db.exec('PRAGMA journal_mode = DELETE;');
    }
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS income_streams (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
        frequency TEXT NOT NULL,
        interval_count INTEGER NOT NULL DEFAULT 1 CHECK (interval_count >= 1),
        interval_unit TEXT NOT NULL DEFAULT 'months',
        anchor_date TEXT NOT NULL,
        is_primary INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS costs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
        cost_type TEXT NOT NULL CHECK (cost_type IN ('once', 'recurring')),
        frequency TEXT NOT NULL,
        interval_count INTEGER NOT NULL DEFAULT 1 CHECK (interval_count >= 1),
        interval_unit TEXT NOT NULL DEFAULT 'months',
        due_date TEXT NOT NULL,
        end_date TEXT,
        category TEXT NOT NULL DEFAULT 'General',
        is_essential INTEGER NOT NULL DEFAULT 1,
        paid INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        posted_date TEXT NOT NULL,
        description TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        category TEXT NOT NULL DEFAULT 'Other',
        source TEXT NOT NULL DEFAULT 'manual',
        import_hash TEXT UNIQUE,
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(posted_date DESC, id DESC);

      CREATE TABLE IF NOT EXISTS savings_goals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        target_cents INTEGER NOT NULL CHECK (target_cents > 0),
        current_cents INTEGER NOT NULL DEFAULT 0 CHECK (current_cents >= 0),
        per_paycheck_cents INTEGER NOT NULL DEFAULT 0 CHECK (per_paycheck_cents >= 0),
        target_date TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS category_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pattern TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL
      );
    `);

    this._migrateCostsDebtColumns();
    this._seedDefaults();
  }

  _migrateCostsDebtColumns() {
    const cols = plainRows(this.db.prepare('PRAGMA table_info(costs)').all());
    const colNames = new Set(cols.map((c) => c.name));
    const additions = [
      ['is_debt', 'INTEGER NOT NULL DEFAULT 0'],
      ['debt_balance_cents', 'INTEGER'],
      ['debt_original_cents', 'INTEGER'],
      ['debt_apr_bps', 'INTEGER NOT NULL DEFAULT 0'],
      ['debt_target_date', 'TEXT']
    ];
    for (const [name, def] of additions) {
      if (!colNames.has(name)) {
        this.db.exec(`ALTER TABLE costs ADD COLUMN ${name} ${def};`);
      }
    }
  }

  _seedDefaults() {
    const defaults = {
      onboarding_completed: '0',
      currency: 'USD',
      starting_balance_cents: '185000',
      safety_buffer_cents: '50000',
      theme: 'light'
    };

    const insertSetting = this.db.prepare(
      'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
    );
    for (const [k, v] of Object.entries(defaults)) {
      insertSetting.run(k, v);
    }

    const rulesSeeded = this.getSetting('rules_seeded');
    if (rulesSeeded !== '1') {
      const insertRule = this.db.prepare(
        'INSERT OR IGNORE INTO category_rules (pattern, category) VALUES (?, ?)'
      );
      for (const rule of DEFAULT_CATEGORY_RULES) {
        insertRule.run(rule.pattern, rule.category);
      }
      this.setSetting('rules_seeded', '1');
    }
  }

  close() {
    this.db.close();
  }

  getSetting(key) {
    const row = plainRow(
      this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
    );
    return row ? row.value : null;
  }

  setSetting(key, value) {
    this.db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(String(key), String(value));
  }

  getAllSettings() {
    const rows = plainRows(this.db.prepare('SELECT key, value FROM settings').all());
    const out = {};
    for (const r of rows) out[r.key] = r.value;
    return out;
  }

  updateSettings(patch) {
    const allowed = new Set([
      'onboarding_completed',
      'currency',
      'starting_balance_cents',
      'safety_buffer_cents',
      'theme'
    ]);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const [k, v] of Object.entries(patch || {})) {
        if (!allowed.has(k)) continue;
        if (k === 'starting_balance_cents' || k === 'safety_buffer_cents') {
          const parsed = Number.parseInt(v, 10);
          if (!Number.isFinite(parsed)) {
            throw new Error(`Invalid integer value for ${k}`);
          }
          this.setSetting(k, String(parsed));
        } else if (k === 'theme') {
          this.setSetting(k, v === 'dark' ? 'dark' : 'light');
        } else if (k === 'onboarding_completed') {
          this.setSetting(k, v === '1' || v === true ? '1' : '0');
        } else {
          this.setSetting(k, String(v));
        }
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return this.getAllSettings();
  }

  getIncomes() {
    return plainRows(
      this.db
        .prepare('SELECT * FROM income_streams ORDER BY is_primary DESC, id ASC')
        .all()
    );
  }

  getCosts() {
    return plainRows(
      this.db
        .prepare('SELECT * FROM costs ORDER BY paid ASC, due_date ASC, id ASC')
        .all()
    );
  }

  getGoals() {
    return plainRows(
      this.db.prepare('SELECT * FROM savings_goals ORDER BY id ASC').all()
    );
  }

  getRules() {
    return plainRows(
      this.db.prepare('SELECT * FROM category_rules ORDER BY id DESC').all()
    );
  }

  getTransactions({ limit = 500, search = '', category = '' } = {}) {
    const clauses = [];
    const params = [];
    if (search) {
      clauses.push('(LOWER(description) LIKE ? OR LOWER(category) LIKE ? OR LOWER(notes) LIKE ?)');
      const term = `%${String(search).toLowerCase()}%`;
      params.push(term, term, term);
    }
    if (category && category !== 'all') {
      clauses.push('category = ?');
      params.push(category);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const sql = `SELECT * FROM transactions ${where} ORDER BY posted_date DESC, id DESC LIMIT ?`;
    params.push(Math.max(1, Math.min(2000, Number(limit) || 500)));
    return plainRows(this.db.prepare(sql).all(...params));
  }

  getTransactionStats() {
    const totals = plainRow(
      this.db
        .prepare(`
          SELECT
            COUNT(*) AS totalCount,
            COALESCE(SUM(CASE WHEN amount_cents > 0 THEN amount_cents ELSE 0 END), 0) AS totalInflowCents,
            COALESCE(SUM(CASE WHEN amount_cents < 0 THEN -amount_cents ELSE 0 END), 0) AS totalOutflowCents
          FROM transactions
        `)
        .get()
    );
    const byCategory = plainRows(
      this.db
        .prepare(`
          SELECT category,
            COUNT(*) AS txCount,
            COALESCE(SUM(CASE WHEN amount_cents < 0 THEN -amount_cents ELSE 0 END), 0) AS spentCents
          FROM transactions
          WHERE amount_cents < 0
          GROUP BY category
          ORDER BY spentCents DESC
        `)
        .all()
    );
    return {
      totalCount: totals ? totals.totalCount : 0,
      totalInflowCents: totals ? totals.totalInflowCents : 0,
      totalOutflowCents: totals ? totals.totalOutflowCents : 0,
      byCategory
    };
  }

  savePaySetup(payload) {
    const {
      name = 'Primary Paycheck',
      amount_cents,
      frequency = 'biweekly',
      interval_count = 1,
      interval_unit = 'months',
      anchor_date,
      starting_balance_cents,
      completeOnboarding = false
    } = payload;

    const amt = Number.parseInt(amount_cents, 10);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error('Paycheck amount must be greater than $0.00');
    }
    if (!VALID_FREQUENCIES.has(frequency) || frequency === 'once') {
      throw new Error(`Invalid paycheck frequency: ${frequency}`);
    }
    const anchor = isValidISODate(anchor_date) ? anchor_date : nextWeekdayISO(todayISO(), 5);
    const count = Math.max(1, Number.parseInt(interval_count, 10) || 1);
    const unit = VALID_INTERVAL_UNITS.has(interval_unit) ? interval_unit : 'months';

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existingPrimary = plainRow(
        this.db.prepare('SELECT id FROM income_streams WHERE is_primary = 1 ORDER BY id ASC LIMIT 1').get()
      );
      let primaryId;
      if (existingPrimary) {
        this.db
          .prepare(`
            UPDATE income_streams
            SET name = ?, amount_cents = ?, frequency = ?, interval_count = ?, interval_unit = ?, anchor_date = ?, active = 1
            WHERE id = ?
          `)
          .run(String(name).trim() || 'Primary Paycheck', amt, frequency, count, unit, anchor, existingPrimary.id);
        primaryId = existingPrimary.id;
      } else {
        const res = this.db
          .prepare(`
            INSERT INTO income_streams (name, amount_cents, frequency, interval_count, interval_unit, anchor_date, is_primary, active)
            VALUES (?, ?, ?, ?, ?, ?, 1, 1)
          `)
          .run(String(name).trim() || 'Primary Paycheck', amt, frequency, count, unit, anchor);
        primaryId = Number(res.lastInsertRowid);
      }

      if (starting_balance_cents !== undefined && starting_balance_cents !== null && starting_balance_cents !== '') {
        const bal = Number.parseInt(starting_balance_cents, 10);
        if (!Number.isFinite(bal)) throw new Error('Invalid starting balance');
        this.setSetting('starting_balance_cents', String(bal));
      }

      if (completeOnboarding) {
        this.setSetting('onboarding_completed', '1');
      }

      this.db.exec('COMMIT');
      return plainRow(this.db.prepare('SELECT * FROM income_streams WHERE id = ?').get(primaryId));
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  upsertIncome(data, id = null) {
    const name = String(data.name || '').trim();
    if (!name) throw new Error('Income name is required');
    const amount_cents = Number.parseInt(data.amount_cents, 10);
    if (!Number.isFinite(amount_cents) || amount_cents <= 0) {
      throw new Error('Income amount must be greater than $0.00');
    }
    const frequency = VALID_FREQUENCIES.has(data.frequency) ? data.frequency : 'monthly';
    const interval_count = Math.max(1, Number.parseInt(data.interval_count, 10) || 1);
    const interval_unit = VALID_INTERVAL_UNITS.has(data.interval_unit) ? data.interval_unit : 'months';
    const anchor_date = isValidISODate(data.anchor_date) ? data.anchor_date : todayISO();
    const is_primary = data.is_primary ? 1 : 0;
    const active = data.active === 0 || data.active === false ? 0 : 1;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (is_primary) {
        this.db.prepare('UPDATE income_streams SET is_primary = 0').run();
      }
      let targetId = id ? Number.parseInt(id, 10) : null;
      if (targetId) {
        const res = this.db
          .prepare(`
            UPDATE income_streams
            SET name = ?, amount_cents = ?, frequency = ?, interval_count = ?, interval_unit = ?, anchor_date = ?, is_primary = ?, active = ?
            WHERE id = ?
          `)
          .run(name, amount_cents, frequency, interval_count, interval_unit, anchor_date, is_primary, active, targetId);
        if (res.changes === 0) throw new Error('Income stream not found');
      } else {
        const res = this.db
          .prepare(`
            INSERT INTO income_streams (name, amount_cents, frequency, interval_count, interval_unit, anchor_date, is_primary, active)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(name, amount_cents, frequency, interval_count, interval_unit, anchor_date, is_primary, active);
        targetId = Number(res.lastInsertRowid);
      }
      this.db.exec('COMMIT');
      return plainRow(this.db.prepare('SELECT * FROM income_streams WHERE id = ?').get(targetId));
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  deleteIncome(id) {
    const rowId = Number.parseInt(id, 10);
    const row = plainRow(this.db.prepare('SELECT * FROM income_streams WHERE id = ?').get(rowId));
    if (!row) throw new Error('Income stream not found');
    const res = this.db.prepare('DELETE FROM income_streams WHERE id = ?').run(rowId);
    // Ensure another stream becomes primary if the primary was deleted
    if (row.is_primary === 1) {
      const next = plainRow(this.db.prepare('SELECT id FROM income_streams ORDER BY id ASC LIMIT 1').get());
      if (next) {
        this.db.prepare('UPDATE income_streams SET is_primary = 1 WHERE id = ?').run(next.id);
      }
    }
    return { deleted: res.changes > 0 };
  }

  _normalizeCostInput(data) {
    const name = String(data.name || '').trim();
    if (!name) throw new Error('Cost name is required');

    const is_debt = data.is_debt === 1 || data.is_debt === true ? 1 : 0;

    let cost_type = is_debt
      ? 'recurring'
      : data.cost_type === 'once' || data.frequency === 'once'
        ? 'once'
        : 'recurring';
    let frequency = cost_type === 'once' ? 'once' : data.frequency || 'monthly';
    if (is_debt && frequency === 'once') {
      frequency = 'monthly';
    }
    if (!VALID_FREQUENCIES.has(frequency)) {
      throw new Error(`Invalid frequency: ${frequency}`);
    }
    if (frequency === 'once') cost_type = 'once';

    const interval_count = Math.max(1, Number.parseInt(data.interval_count, 10) || 1);
    const interval_unit = VALID_INTERVAL_UNITS.has(data.interval_unit) ? data.interval_unit : 'months';
    const due_date = isValidISODate(data.due_date) ? data.due_date : todayISO();
    const end_date = !is_debt && data.end_date && isValidISODate(data.end_date) ? data.end_date : null;
    const category = String(data.category || (is_debt ? 'Debt' : 'General')).trim() || 'General';
    const is_essential = data.is_essential === 0 || data.is_essential === false ? 0 : 1;
    const paid = data.paid ? 1 : 0;
    const active = data.active === 0 || data.active === false ? 0 : 1;
    const notes = String(data.notes || '');

    let debt_balance_cents = null;
    let debt_original_cents = null;
    let debt_apr_bps = 0;
    let debt_target_date = null;
    let amount_cents = Number.parseInt(data.amount_cents, 10);

    if (is_debt) {
      debt_balance_cents = Number.parseInt(data.debt_balance_cents, 10);
      if (!Number.isFinite(debt_balance_cents) || debt_balance_cents < 0) {
        throw new Error('Debt balance owed must be $0.00 or greater');
      }
      if (debt_balance_cents === 0 && !paid) {
        throw new Error('Debt balance owed must be greater than $0.00');
      }
      const parsedOrig = Number.parseInt(data.debt_original_cents, 10);
      debt_original_cents =
        Number.isFinite(parsedOrig) && parsedOrig > 0
          ? Math.max(parsedOrig, debt_balance_cents)
          : debt_balance_cents;
      debt_apr_bps = Math.max(0, Number.parseInt(data.debt_apr_bps ?? 0, 10) || 0);
      debt_target_date =
        data.debt_target_date && isValidISODate(data.debt_target_date) ? data.debt_target_date : null;

      if ((!Number.isFinite(amount_cents) || amount_cents <= 0) && debt_balance_cents > 0 && debt_target_date) {
        const plan = computeDebtPayoffPlan({
          balanceCents: debt_balance_cents,
          aprBps: debt_apr_bps,
          frequency,
          intervalCount: interval_count,
          intervalUnit: interval_unit,
          firstPaymentDate: due_date,
          targetDate: debt_target_date
        });
        amount_cents = plan.paymentCents;
      }
    }

    if (!Number.isFinite(amount_cents) || amount_cents <= 0) {
      throw new Error('Cost amount must be greater than $0.00');
    }

    return {
      name,
      amount_cents,
      cost_type,
      frequency,
      interval_count,
      interval_unit,
      due_date,
      end_date,
      category,
      is_essential,
      paid,
      active,
      notes,
      is_debt,
      debt_balance_cents,
      debt_original_cents,
      debt_apr_bps,
      debt_target_date
    };
  }

  createCost(data) {
    const c = this._normalizeCostInput(data);
    const res = this.db
      .prepare(`
        INSERT INTO costs (
          name, amount_cents, cost_type, frequency, interval_count, interval_unit,
          due_date, end_date, category, is_essential, paid, active, notes,
          is_debt, debt_balance_cents, debt_original_cents, debt_apr_bps, debt_target_date
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        c.name,
        c.amount_cents,
        c.cost_type,
        c.frequency,
        c.interval_count,
        c.interval_unit,
        c.due_date,
        c.end_date,
        c.category,
        c.is_essential,
        c.paid,
        c.active,
        c.notes,
        c.is_debt,
        c.debt_balance_cents,
        c.debt_original_cents,
        c.debt_apr_bps,
        c.debt_target_date
      );
    return plainRow(this.db.prepare('SELECT * FROM costs WHERE id = ?').get(Number(res.lastInsertRowid)));
  }

  updateCost(id, data) {
    const rowId = Number.parseInt(id, 10);
    const existing = plainRow(this.db.prepare('SELECT * FROM costs WHERE id = ?').get(rowId));
    if (!existing) throw new Error('Cost item not found');
    const c = this._normalizeCostInput({ ...existing, ...data });
    this.db
      .prepare(`
        UPDATE costs
        SET name = ?, amount_cents = ?, cost_type = ?, frequency = ?, interval_count = ?, interval_unit = ?,
            due_date = ?, end_date = ?, category = ?, is_essential = ?, paid = ?, active = ?, notes = ?,
            is_debt = ?, debt_balance_cents = ?, debt_original_cents = ?, debt_apr_bps = ?, debt_target_date = ?
        WHERE id = ?
      `)
      .run(
        c.name,
        c.amount_cents,
        c.cost_type,
        c.frequency,
        c.interval_count,
        c.interval_unit,
        c.due_date,
        c.end_date,
        c.category,
        c.is_essential,
        c.paid,
        c.active,
        c.notes,
        c.is_debt,
        c.debt_balance_cents,
        c.debt_original_cents,
        c.debt_apr_bps,
        c.debt_target_date,
        rowId
      );
    return plainRow(this.db.prepare('SELECT * FROM costs WHERE id = ?').get(rowId));
  }

  deleteCost(id) {
    const rowId = Number.parseInt(id, 10);
    const res = this.db.prepare('DELETE FROM costs WHERE id = ?').run(rowId);
    if (res.changes === 0) throw new Error('Cost item not found');
    return { deleted: true };
  }

  markCostPaid(id, paidDateISO = todayISO()) {
    const rowId = Number.parseInt(id, 10);
    const cost = plainRow(this.db.prepare('SELECT * FROM costs WHERE id = ?').get(rowId));
    if (!cost) throw new Error('Cost item not found');
    const postedDate = isValidISODate(paidDateISO) ? paidDateISO : todayISO();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const uniqueHash = crypto
        .createHash('sha256')
        .update(`bill_paid|${cost.id}|${postedDate}|${Date.now()}|${Math.random()}`)
        .digest('hex');

      let paymentCents = Math.abs(cost.amount_cents);
      let newDebtBalance = null;
      let txNotes = `Paid from scheduled ${cost.cost_type} cost`;

      if (cost.is_debt === 1) {
        const curDebtBal = Math.max(0, Number.parseInt(cost.debt_balance_cents ?? 0, 10) || 0);
        const apr = Math.max(0, Number.parseInt(cost.debt_apr_bps ?? 0, 10) || 0);
        const periodsPerYear =
          occurrencesPerYear(cost.frequency, cost.interval_count, cost.interval_unit) || 12;
        const periodicRate = apr > 0 ? (apr / 10000) / periodsPerYear : 0;
        const interestCents = periodicRate > 0 ? Math.round(curDebtBal * periodicRate) : 0;
        const dueWithInterest = curDebtBal + interestCents;
        paymentCents = curDebtBal > 0 ? Math.min(Math.abs(cost.amount_cents), dueWithInterest) : Math.abs(cost.amount_cents);
        newDebtBalance = Math.max(0, dueWithInterest - paymentCents);
        txNotes =
          newDebtBalance === 0
            ? 'Final debt payoff payment'
            : `Debt payment (remaining balance: $${(newDebtBalance / 100).toFixed(2)})`;
      }

      this.db
        .prepare(`
          INSERT INTO transactions (posted_date, description, amount_cents, category, source, import_hash, notes)
          VALUES (?, ?, ?, ?, 'bill_paid', ?, ?)
        `)
        .run(
          postedDate,
          cost.name,
          -paymentCents,
          cost.category || 'General',
          uniqueHash,
          txNotes
        );

      // Deduct from checking starting balance so cashflow stays synchronized
      const curBal = Number.parseInt(this.getSetting('starting_balance_cents') || '0', 10) || 0;
      this.setSetting('starting_balance_cents', String(curBal - paymentCents));

      if (cost.is_debt === 1) {
        if (newDebtBalance <= 0) {
          this.db
            .prepare('UPDATE costs SET debt_balance_cents = 0, paid = 1, active = 0 WHERE id = ?')
            .run(rowId);
        } else {
          const nextDue = getNextOccurrenceAfter(
            { ...cost, anchor_date: cost.due_date },
            cost.due_date >= postedDate ? cost.due_date : postedDate
          );
          if (nextDue) {
            this.db
              .prepare('UPDATE costs SET debt_balance_cents = ?, due_date = ? WHERE id = ?')
              .run(newDebtBalance, nextDue, rowId);
          } else {
            this.db
              .prepare('UPDATE costs SET debt_balance_cents = ? WHERE id = ?')
              .run(newDebtBalance, rowId);
          }
        }
      } else if (cost.cost_type === 'once' || cost.frequency === 'once') {
        this.db.prepare('UPDATE costs SET paid = 1 WHERE id = ?').run(rowId);
      } else {
        const nextDue = getNextOccurrenceAfter(
          { ...cost, anchor_date: cost.due_date },
          cost.due_date >= postedDate ? cost.due_date : postedDate
        );
        if (nextDue) {
          this.db.prepare('UPDATE costs SET due_date = ? WHERE id = ?').run(nextDue, rowId);
        }
      }

      this.db.exec('COMMIT');
      return plainRow(this.db.prepare('SELECT * FROM costs WHERE id = ?').get(rowId));
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  createTransaction(data) {
    const posted_date = isValidISODate(data.posted_date) ? data.posted_date : todayISO();
    const description = String(data.description || '').trim();
    if (!description) throw new Error('Transaction description is required');
    const amount_cents = Number.parseInt(data.amount_cents, 10);
    if (!Number.isFinite(amount_cents) || amount_cents === 0) {
      throw new Error('Transaction amount must be non-zero');
    }
    const rules = this.getRules();
    const category =
      String(data.category || '').trim() ||
      categorizeDescription(description, rules, amount_cents);
    const source = String(data.source || 'manual');
    const notes = String(data.notes || '');
    const import_hash =
      data.import_hash ||
      crypto
        .createHash('sha256')
        .update(`manual|${posted_date}|${amount_cents}|${description}|${Date.now()}|${Math.random()}`)
        .digest('hex');

    const res = this.db
      .prepare(`
        INSERT INTO transactions (posted_date, description, amount_cents, category, source, import_hash, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(posted_date, description, amount_cents, category, source, import_hash, notes);
    return plainRow(this.db.prepare('SELECT * FROM transactions WHERE id = ?').get(Number(res.lastInsertRowid)));
  }

  updateTransaction(id, data) {
    const rowId = Number.parseInt(id, 10);
    const existing = plainRow(this.db.prepare('SELECT * FROM transactions WHERE id = ?').get(rowId));
    if (!existing) throw new Error('Transaction not found');

    const posted_date = isValidISODate(data.posted_date) ? data.posted_date : existing.posted_date;
    const description =
      data.description !== undefined ? String(data.description).trim() || existing.description : existing.description;
    const amount_cents =
      data.amount_cents !== undefined ? Number.parseInt(data.amount_cents, 10) : existing.amount_cents;
    if (!Number.isFinite(amount_cents)) throw new Error('Invalid transaction amount');
    const category =
      data.category !== undefined ? String(data.category).trim() || 'Other' : existing.category;
    const notes = data.notes !== undefined ? String(data.notes) : existing.notes;

    this.db
      .prepare(`
        UPDATE transactions
        SET posted_date = ?, description = ?, amount_cents = ?, category = ?, notes = ?
        WHERE id = ?
      `)
      .run(posted_date, description, amount_cents, category, notes, rowId);
    return plainRow(this.db.prepare('SELECT * FROM transactions WHERE id = ?').get(rowId));
  }

  deleteTransaction(id) {
    const rowId = Number.parseInt(id, 10);
    const res = this.db.prepare('DELETE FROM transactions WHERE id = ?').run(rowId);
    if (res.changes === 0) throw new Error('Transaction not found');
    return { deleted: true };
  }

  findExistingImportHashes(hashes = []) {
    if (!Array.isArray(hashes) || hashes.length === 0) return new Set();
    const existing = new Set();
    const stmt = this.db.prepare('SELECT import_hash FROM transactions WHERE import_hash = ?');
    for (const h of hashes) {
      if (!h) continue;
      if (stmt.get(h)) existing.add(h);
    }
    return existing;
  }

  commitImportedTransactions(rows = []) {
    if (!Array.isArray(rows)) throw new Error('Expected array of transactions');
    let inserted = 0;
    let skippedDuplicates = 0;

    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO transactions (posted_date, description, amount_cents, category, source, import_hash, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        if (!row || !isValidISODate(row.posted_date) || !Number.isInteger(row.amount_cents)) {
          continue;
        }
        const desc = String(row.description || 'Bank Transaction').trim() || 'Bank Transaction';
        const cat = String(row.category || 'Other').trim() || 'Other';
        const source = String(row.source || 'csv');
        const hash =
          row.import_hash ||
          crypto
            .createHash('sha256')
            .update(`${row.posted_date}|${row.amount_cents}|${desc.toLowerCase()}|0`)
            .digest('hex');

        const res = stmt.run(row.posted_date, desc, row.amount_cents, cat, source, hash, String(row.notes || ''));
        if (res.changes > 0) {
          inserted += 1;
        } else {
          skippedDuplicates += 1;
        }
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return { inserted, skippedDuplicates };
  }

  upsertGoal(data, id = null) {
    const name = String(data.name || '').trim();
    if (!name) throw new Error('Goal name is required');
    const target_cents = Number.parseInt(data.target_cents, 10);
    if (!Number.isFinite(target_cents) || target_cents <= 0) {
      throw new Error('Target amount must be greater than $0.00');
    }
    const current_cents = Math.max(0, Number.parseInt(data.current_cents ?? 0, 10) || 0);
    const per_paycheck_cents = Math.max(0, Number.parseInt(data.per_paycheck_cents ?? 0, 10) || 0);
    const target_date = data.target_date && isValidISODate(data.target_date) ? data.target_date : null;

    const targetId = id ? Number.parseInt(id, 10) : null;
    if (targetId) {
      const res = this.db
        .prepare(`
          UPDATE savings_goals
          SET name = ?, target_cents = ?, current_cents = ?, per_paycheck_cents = ?, target_date = ?
          WHERE id = ?
        `)
        .run(name, target_cents, current_cents, per_paycheck_cents, target_date, targetId);
      if (res.changes === 0) throw new Error('Savings goal not found');
      return plainRow(this.db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(targetId));
    }

    const res = this.db
      .prepare(`
        INSERT INTO savings_goals (name, target_cents, current_cents, per_paycheck_cents, target_date)
        VALUES (?, ?, ?, ?, ?)
      `)
      .run(name, target_cents, current_cents, per_paycheck_cents, target_date);
    return plainRow(this.db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(Number(res.lastInsertRowid)));
  }

  contributeToGoal(id, deltaCents) {
    const rowId = Number.parseInt(id, 10);
    const delta = Number.parseInt(deltaCents, 10);
    if (!Number.isFinite(delta) || delta === 0) throw new Error('Contribution amount must be non-zero');
    const goal = plainRow(this.db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(rowId));
    if (!goal) throw new Error('Savings goal not found');
    const nextCurrent = Math.max(0, goal.current_cents + delta);
    this.db.prepare('UPDATE savings_goals SET current_cents = ? WHERE id = ?').run(nextCurrent, rowId);
    return plainRow(this.db.prepare('SELECT * FROM savings_goals WHERE id = ?').get(rowId));
  }

  deleteGoal(id) {
    const rowId = Number.parseInt(id, 10);
    const res = this.db.prepare('DELETE FROM savings_goals WHERE id = ?').run(rowId);
    if (res.changes === 0) throw new Error('Savings goal not found');
    return { deleted: true };
  }

  upsertCategoryRule(pattern, category, applyToExisting = true) {
    const pat = String(pattern || '').trim();
    const cat = String(category || '').trim();
    if (!pat || !cat) throw new Error('Pattern and category are required');

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('INSERT INTO category_rules (pattern, category) VALUES (?, ?) ON CONFLICT(pattern) DO UPDATE SET category = excluded.category')
        .run(pat, cat);

      let updatedTransactions = 0;
      if (applyToExisting) {
        const allTx = plainRows(this.db.prepare('SELECT id, description, category FROM transactions').all());
        const upd = this.db.prepare('UPDATE transactions SET category = ? WHERE id = ?');
        let re;
        try {
          re = new RegExp(pat, 'i');
        } catch {
          re = null;
        }
        for (const tx of allTx) {
          const matched = re
            ? re.test(tx.description)
            : tx.description.toLowerCase().includes(pat.toLowerCase());
          if (matched && tx.category !== cat) {
            upd.run(cat, tx.id);
            updatedTransactions += 1;
          }
        }
      }

      this.db.exec('COMMIT');
      const rule = plainRow(this.db.prepare('SELECT * FROM category_rules WHERE pattern = ?').get(pat));
      return { rule, updatedTransactions };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  deleteCategoryRule(id) {
    const rowId = Number.parseInt(id, 10);
    const res = this.db.prepare('DELETE FROM category_rules WHERE id = ?').run(rowId);
    if (res.changes === 0) throw new Error('Rule not found');
    return { deleted: true };
  }

  getFullState(today = todayISO()) {
    const settings = this.getAllSettings();
    const incomes = this.getIncomes();
    const costs = this.getCosts();
    const transactions = this.getTransactions({ limit: 400 });
    const transactionStats = this.getTransactionStats();
    const goals = this.getGoals();
    const rules = this.getRules();

    const snapshot = buildFinancialSnapshot({
      settings,
      incomes,
      costs,
      goals,
      today
    });

    const recurringSuggestions = detectRecurringCharges(transactions, costs);

    return {
      today,
      dbPath: this.dbPath,
      settings,
      incomes,
      costs,
      transactions,
      transactionStats,
      goals,
      rules,
      recurringSuggestions,
      snapshot
    };
  }

  exportBackupJSON() {
    return {
      app: 'cadence-finance',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: this.getAllSettings(),
      income_streams: this.getIncomes(),
      costs: this.getCosts(),
      transactions: plainRows(this.db.prepare('SELECT * FROM transactions ORDER BY posted_date DESC, id DESC').all()),
      savings_goals: this.getGoals(),
      category_rules: this.getRules()
    };
  }

  restoreBackupJSON(payload) {
    if (!payload || payload.app !== 'cadence-finance') {
      throw new Error('Invalid backup file: expected cadence-finance JSON export');
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec('DELETE FROM income_streams; DELETE FROM costs; DELETE FROM transactions; DELETE FROM savings_goals; DELETE FROM category_rules; DELETE FROM settings;');

      const insSet = this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
      for (const [k, v] of Object.entries(payload.settings || {})) {
        insSet.run(k, String(v));
      }

      const insInc = this.db.prepare(`
        INSERT INTO income_streams (name, amount_cents, frequency, interval_count, interval_unit, anchor_date, is_primary, active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const i of payload.income_streams || []) {
        insInc.run(i.name, i.amount_cents, i.frequency, i.interval_count || 1, i.interval_unit || 'months', i.anchor_date, i.is_primary ? 1 : 0, i.active === 0 ? 0 : 1);
      }

      const insCost = this.db.prepare(`
        INSERT INTO costs (
          name, amount_cents, cost_type, frequency, interval_count, interval_unit,
          due_date, end_date, category, is_essential, paid, active, notes,
          is_debt, debt_balance_cents, debt_original_cents, debt_apr_bps, debt_target_date
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const c of payload.costs || []) {
        insCost.run(
          c.name,
          c.amount_cents,
          c.cost_type,
          c.frequency,
          c.interval_count || 1,
          c.interval_unit || 'months',
          c.due_date,
          c.end_date || null,
          c.category || 'General',
          c.is_essential ? 1 : 0,
          c.paid ? 1 : 0,
          c.active === 0 ? 0 : 1,
          c.notes || '',
          c.is_debt ? 1 : 0,
          c.debt_balance_cents ?? null,
          c.debt_original_cents ?? null,
          c.debt_apr_bps ?? 0,
          c.debt_target_date || null
        );
      }

      const insTx = this.db.prepare(`
        INSERT OR IGNORE INTO transactions (posted_date, description, amount_cents, category, source, import_hash, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const t of payload.transactions || []) {
        insTx.run(t.posted_date, t.description, t.amount_cents, t.category || 'Other', t.source || 'restore', t.import_hash || null, t.notes || '');
      }

      const insGoal = this.db.prepare(`
        INSERT INTO savings_goals (name, target_cents, current_cents, per_paycheck_cents, target_date)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const g of payload.savings_goals || []) {
        insGoal.run(g.name, g.target_cents, g.current_cents || 0, g.per_paycheck_cents || 0, g.target_date || null);
      }

      const insRule = this.db.prepare('INSERT OR IGNORE INTO category_rules (pattern, category) VALUES (?, ?)');
      for (const r of payload.category_rules || []) {
        insRule.run(r.pattern, r.category);
      }

      this.db.exec('COMMIT');
      this._seedDefaults();
      return this.getFullState();
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  exportTransactionsCSV() {
    const txs = plainRows(
      this.db.prepare('SELECT posted_date, description, amount_cents, category, source, notes FROM transactions ORDER BY posted_date DESC, id DESC').all()
    );
    const lines = ['Date,Description,Amount,Category,Source,Notes'];
    for (const tx of txs) {
      const sign = tx.amount_cents < 0 ? '-' : '';
      const abs = Math.abs(tx.amount_cents);
      const amountStr = `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
      lines.push(
        [
          escapeCSVCell(tx.posted_date),
          escapeCSVCell(tx.description),
          escapeCSVCell(amountStr),
          escapeCSVCell(tx.category),
          escapeCSVCell(tx.source),
          escapeCSVCell(tx.notes)
        ].join(',')
      );
    }
    return lines.join('\n');
  }

  resetAllData() {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec(`
        DELETE FROM income_streams;
        DELETE FROM costs;
        DELETE FROM transactions;
        DELETE FROM savings_goals;
        DELETE FROM category_rules;
        DELETE FROM settings;
      `);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    this._seedDefaults();
    return this.getFullState();
  }

  loadDemoData(today = todayISO()) {
    const nextFriday = nextWeekdayISO(today, 5);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec('DELETE FROM income_streams; DELETE FROM costs; DELETE FROM transactions; DELETE FROM savings_goals;');
      this.setSetting('starting_balance_cents', '342000');
      this.setSetting('safety_buffer_cents', '75000');
      this.setSetting('onboarding_completed', '1');

      const insInc = this.db.prepare(`
        INSERT INTO income_streams (name, amount_cents, frequency, interval_count, interval_unit, anchor_date, is_primary, active)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      `);
      insInc.run('Primary Paycheck', 265000, 'biweekly', 1, 'months', nextFriday, 1);
      insInc.run('Design Freelance Retainer', 45000, 'monthly', 1, 'months', addDaysISO(today, 12), 0);

      const insCost = this.db.prepare(`
        INSERT INTO costs (name, amount_cents, cost_type, frequency, interval_count, interval_unit, due_date, category, is_essential, paid, active, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)
      `);
      insCost.run('Apartment Rent', 158000, 'recurring', 'monthly', 1, 'months', addDaysISO(today, 16), 'Housing', 1, 'Autopay on 1st');
      insCost.run('Weekly Groceries Budget', 14500, 'recurring', 'weekly', 1, 'weeks', addDaysISO(today, 3), 'Groceries', 1, 'Trader Joes & market');
      insCost.run('Electric & Gas Utility', 11800, 'recurring', 'monthly', 1, 'months', addDaysISO(today, 9), 'Utilities', 1, 'Monthly meter bill');
      insCost.run('Fiber Internet & Mobile', 11500, 'recurring', 'monthly', 1, 'months', addDaysISO(today, 6), 'Utilities', 1, 'Bundled plan');
      insCost.run('Auto Insurance', 62400, 'recurring', 'semiannual', 1, 'months', addDaysISO(today, 38), 'Transport', 1, 'Every 6 months');
      insCost.run('Gym Membership', 4200, 'recurring', 'monthly', 1, 'months', addDaysISO(today, 19), 'Health', 0, 'Flexible wellness');
      insCost.run('Winter Brake Pad Service', 31000, 'once', 'once', 1, 'months', addDaysISO(today, 8), 'Transport', 1, 'Scheduled shop visit');

      const insGoal = this.db.prepare(`
        INSERT INTO savings_goals (name, target_cents, current_cents, per_paycheck_cents, target_date)
        VALUES (?, ?, ?, ?, ?)
      `);
      insGoal.run('Emergency Runway (3 Mo)', 900000, 342000, 17500, addDaysISO(today, 365));
      insGoal.run('Spring Kyoto Trip', 240000, 82000, 9500, addDaysISO(today, 160));
      insGoal.run('Laptop Upgrade Fund', 160000, 45000, 6000, addDaysISO(today, 180));

      const demoTxs = [
        [addDaysISO(today, -2), 'TRADER JOES #104', -13840, 'Groceries'],
        [addDaysISO(today, -4), 'BLUE BOTTLE COFFEE', -675, 'Dining'],
        [addDaysISO(today, -6), 'STREAMLINE VIDEO MONTHLY', -1799, 'Subscriptions'],
        [addDaysISO(today, -8), 'CLOUD DRIVE PRO 2TB', -999, 'Subscriptions'],
        [addDaysISO(today, -9), 'GUSTO PAYROLL DEPOSIT', 265000, 'Income'],
        [addDaysISO(today, -11), 'SHELL OIL STATION', -4620, 'Transport'],
        [addDaysISO(today, -15), 'RIVERDALE APARTMENTS RENT', -158000, 'Housing'],
        [addDaysISO(today, -18), 'WHOLE FOODS MARKET', -15120, 'Groceries'],
        [addDaysISO(today, -23), 'GUSTO PAYROLL DEPOSIT', 265000, 'Income'],
        [addDaysISO(today, -36), 'STREAMLINE VIDEO MONTHLY', -1799, 'Subscriptions'],
        [addDaysISO(today, -38), 'CLOUD DRIVE PRO 2TB', -999, 'Subscriptions'],
        [addDaysISO(today, -66), 'STREAMLINE VIDEO MONTHLY', -1799, 'Subscriptions'],
        [addDaysISO(today, -68), 'CLOUD DRIVE PRO 2TB', -999, 'Subscriptions']
      ];

      const insTx = this.db.prepare(`
        INSERT OR IGNORE INTO transactions (posted_date, description, amount_cents, category, source, import_hash, notes)
        VALUES (?, ?, ?, ?, 'demo', ?, 'Sample workspace entry')
      `);
      demoTxs.forEach(([dt, desc, amt, cat], idx) => {
        const h = crypto.createHash('sha256').update(`demo|${dt}|${amt}|${desc}|${idx}`).digest('hex');
        insTx.run(dt, desc, amt, cat, h);
      });

      this.db.exec('COMMIT');
      return this.getFullState(today);
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
}

module.exports = {
  CadenceDB
};
