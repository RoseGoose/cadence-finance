'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseMoneyToCents, tryParseMoneyToCents } = require('../core/money');
const { todayISO } = require('../core/frequencies');
const { computeDebtPayoffPlan } = require('../core/debt');
const { buildFinancialSnapshot } = require('../core/forecast');
const { parseImportPreview } = require('../core/importers');

const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

function sendJSON(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJSONBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body exceeds 10 MB limit'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function parseAmountField(rawAmountCents, rawAmountStr) {
  if (rawAmountCents !== undefined && rawAmountCents !== null && rawAmountCents !== '') {
    const n = Number(rawAmountCents);
    if (Number.isInteger(n)) return n;
  }
  if (rawAmountStr !== undefined && rawAmountStr !== null && String(rawAmountStr).trim() !== '') {
    return parseMoneyToCents(String(rawAmountStr));
  }
  throw new Error('Monetary amount is required');
}

function createApiHandler(db, { samplesDir }) {
  return async function handleApiRequest(req, res, urlObj) {
    const method = req.method.toUpperCase();
    const pathname = urlObj.pathname;

    // CSRF protection for mutating requests
    if (method !== 'GET' && method !== 'HEAD') {
      const clientHeader = req.headers['x-cadence-client'];
      if (clientHeader !== 'desktop-ui') {
        return sendJSON(res, 403, { error: 'Missing required X-Cadence-Client header' });
      }
    }

    try {
      // GET /api/health
      if (method === 'GET' && pathname === '/api/health') {
        return sendJSON(res, 200, { ok: true, today: todayISO() });
      }

      // GET /api/state
      if (method === 'GET' && pathname === '/api/state') {
        return sendJSON(res, 200, db.getFullState());
      }

      // POST /api/onboarding/pay
      if (method === 'POST' && pathname === '/api/onboarding/pay') {
        const body = await readJSONBody(req);
        const amount_cents = parseAmountField(body.amount_cents, body.amount);
        let starting_balance_cents = undefined;
        if (
          body.starting_balance_cents !== undefined ||
          (body.starting_balance !== undefined && String(body.starting_balance).trim() !== '')
        ) {
          starting_balance_cents = parseAmountField(body.starting_balance_cents, body.starting_balance);
        }
        const stream = db.savePaySetup({
          name: body.name || 'Primary Paycheck',
          amount_cents,
          frequency: body.frequency,
          interval_count: body.interval_count,
          interval_unit: body.interval_unit,
          anchor_date: body.anchor_date,
          starting_balance_cents,
          completeOnboarding: Boolean(body.completeOnboarding)
        });
        return sendJSON(res, 200, { stream, state: db.getFullState() });
      }

      // POST /api/onboarding/complete
      if (method === 'POST' && pathname === '/api/onboarding/complete') {
        db.setSetting('onboarding_completed', '1');
        return sendJSON(res, 200, { state: db.getFullState() });
      }

      // POST /api/settings
      if (method === 'POST' && pathname === '/api/settings') {
        const body = await readJSONBody(req);
        const patch = { ...body };
        if (body.starting_balance !== undefined && body.starting_balance_cents === undefined) {
          patch.starting_balance_cents = String(parseMoneyToCents(String(body.starting_balance)));
        }
        if (body.safety_buffer !== undefined && body.safety_buffer_cents === undefined) {
          patch.safety_buffer_cents = String(parseMoneyToCents(String(body.safety_buffer)));
        }
        db.updateSettings(patch);
        return sendJSON(res, 200, { state: db.getFullState() });
      }

      // Incomes CRUD
      if (method === 'POST' && pathname === '/api/incomes') {
        const body = await readJSONBody(req);
        const amount_cents = parseAmountField(body.amount_cents, body.amount);
        const income = db.upsertIncome({ ...body, amount_cents });
        return sendJSON(res, 201, { income, state: db.getFullState() });
      }

      const incomeMatch = pathname.match(/^\/api\/incomes\/(\d+)$/);
      if (incomeMatch) {
        const id = incomeMatch[1];
        if (method === 'PUT') {
          const body = await readJSONBody(req);
          const amount_cents =
            body.amount_cents !== undefined || body.amount !== undefined
              ? parseAmountField(body.amount_cents, body.amount)
              : undefined;
          const income = db.upsertIncome(
            amount_cents !== undefined ? { ...body, amount_cents } : body,
            id
          );
          return sendJSON(res, 200, { income, state: db.getFullState() });
        }
        if (method === 'DELETE') {
          db.deleteIncome(id);
          return sendJSON(res, 200, { state: db.getFullState() });
        }
      }

      // Debt Payoff Plan Preview
      if (method === 'POST' && pathname === '/api/debts/preview') {
        const body = await readJSONBody(req);
        const balanceCents = parseAmountField(body.balance_cents ?? body.debt_balance_cents, body.balance ?? body.debt_balance);
        let aprBps = 0;
        if (body.apr_bps !== undefined && body.apr_bps !== null && body.apr_bps !== '') {
          aprBps = Math.max(0, Number.parseInt(body.apr_bps, 10) || 0);
        } else if (body.apr !== undefined && body.apr !== null && String(body.apr).trim() !== '') {
          const pct = Number.parseFloat(String(body.apr).replace(/%/g, '').trim());
          if (!Number.isFinite(pct) || pct < 0) throw new Error('Invalid APR percentage');
          aprBps = Math.round(pct * 100);
        }
        const plan = computeDebtPayoffPlan({
          balanceCents,
          aprBps,
          frequency: body.frequency || 'monthly',
          intervalCount: Number(body.interval_count) || 1,
          intervalUnit: body.interval_unit || 'months',
          firstPaymentDate: body.first_payment_date || body.due_date || todayISO(),
          targetDate: body.target_date || body.debt_target_date
        });
        return sendJSON(res, 200, { plan });
      }

      // Costs CRUD + Mark Paid
      if (method === 'POST' && pathname === '/api/costs') {
        const body = await readJSONBody(req);
        const patch = { ...body };
        if (body.amount_cents !== undefined || (body.amount !== undefined && String(body.amount).trim() !== '')) {
          patch.amount_cents = parseAmountField(body.amount_cents, body.amount);
        }
        if (body.debt_balance_cents !== undefined || (body.debt_balance !== undefined && String(body.debt_balance).trim() !== '')) {
          patch.debt_balance_cents = parseAmountField(body.debt_balance_cents, body.debt_balance);
        }
        if (body.debt_original_cents !== undefined || (body.debt_original !== undefined && String(body.debt_original).trim() !== '')) {
          patch.debt_original_cents = parseAmountField(body.debt_original_cents, body.debt_original);
        }
        if (body.debt_apr_bps === undefined && body.debt_apr !== undefined && String(body.debt_apr).trim() !== '') {
          const pct = Number.parseFloat(String(body.debt_apr).replace(/%/g, '').trim());
          if (!Number.isFinite(pct) || pct < 0) throw new Error('Invalid APR percentage');
          patch.debt_apr_bps = Math.round(pct * 100);
        }
        const cost = db.createCost(patch);
        return sendJSON(res, 201, { cost, state: db.getFullState() });
      }

      const costPayMatch = pathname.match(/^\/api\/costs\/(\d+)\/pay$/);
      if (costPayMatch && method === 'POST') {
        const body = await readJSONBody(req);
        const cost = db.markCostPaid(costPayMatch[1], body.paid_date);
        return sendJSON(res, 200, { cost, state: db.getFullState() });
      }

      const costMatch = pathname.match(/^\/api\/costs\/(\d+)$/);
      if (costMatch) {
        const id = costMatch[1];
        if (method === 'PUT') {
          const body = await readJSONBody(req);
          const patch = { ...body };
          if (body.amount_cents !== undefined || (body.amount !== undefined && String(body.amount).trim() !== '')) {
            patch.amount_cents = parseAmountField(body.amount_cents, body.amount);
          }
          if (body.debt_balance_cents !== undefined || (body.debt_balance !== undefined && String(body.debt_balance).trim() !== '')) {
            patch.debt_balance_cents = parseAmountField(body.debt_balance_cents, body.debt_balance);
          }
          if (body.debt_original_cents !== undefined || (body.debt_original !== undefined && String(body.debt_original).trim() !== '')) {
            patch.debt_original_cents = parseAmountField(body.debt_original_cents, body.debt_original);
          }
          if (body.debt_apr_bps === undefined && body.debt_apr !== undefined && String(body.debt_apr).trim() !== '') {
            const pct = Number.parseFloat(String(body.debt_apr).replace(/%/g, '').trim());
            if (!Number.isFinite(pct) || pct < 0) throw new Error('Invalid APR percentage');
            patch.debt_apr_bps = Math.round(pct * 100);
          }
          const cost = db.updateCost(id, patch);
          return sendJSON(res, 200, { cost, state: db.getFullState() });
        }
        if (method === 'DELETE') {
          db.deleteCost(id);
          return sendJSON(res, 200, { state: db.getFullState() });
        }
      }

      // Transactions CRUD
      if (method === 'GET' && pathname === '/api/transactions') {
        const limit = urlObj.searchParams.get('limit');
        const search = urlObj.searchParams.get('search') || '';
        const category = urlObj.searchParams.get('category') || '';
        return sendJSON(res, 200, {
          transactions: db.getTransactions({ limit, search, category }),
          stats: db.getTransactionStats()
        });
      }

      if (method === 'POST' && pathname === '/api/transactions') {
        const body = await readJSONBody(req);
        let amount_cents = parseAmountField(body.amount_cents, body.amount);
        if (body.kind === 'expense' && amount_cents > 0) amount_cents = -amount_cents;
        if (body.kind === 'income' && amount_cents < 0) amount_cents = Math.abs(amount_cents);
        const transaction = db.createTransaction({ ...body, amount_cents });
        return sendJSON(res, 201, { transaction, state: db.getFullState() });
      }

      const txMatch = pathname.match(/^\/api\/transactions\/(\d+)$/);
      if (txMatch) {
        const id = txMatch[1];
        if (method === 'PUT') {
          const body = await readJSONBody(req);
          const patch = { ...body };
          if (body.amount_cents !== undefined || body.amount !== undefined) {
            patch.amount_cents = parseAmountField(body.amount_cents, body.amount);
          }
          const transaction = db.updateTransaction(id, patch);
          return sendJSON(res, 200, { transaction, state: db.getFullState() });
        }
        if (method === 'DELETE') {
          db.deleteTransaction(id);
          return sendJSON(res, 200, { state: db.getFullState() });
        }
      }

      // Import Preview & Commit + Sample Statement Loader
      if (method === 'GET' && pathname === '/api/import/sample') {
        const kind = urlObj.searchParams.get('type') === 'ofx' ? 'ofx' : 'csv';
        const sampleFile =
          kind === 'ofx'
            ? path.join(samplesDir, 'sample-statement.ofx')
            : path.join(samplesDir, 'sample-bank-statement.csv');
        const content = fs.readFileSync(sampleFile, 'utf8');
        const rules = db.getRules();
        const preview = parseImportPreview(
          { filename: path.basename(sampleFile), content },
          rules
        );
        const existingHashes = db.findExistingImportHashes(preview.rows.map((r) => r.import_hash));
        const rows = preview.rows.map((r) => ({ ...r, isDuplicate: existingHashes.has(r.import_hash) }));
        const duplicateCount = rows.filter((r) => r.isDuplicate).length;
        return sendJSON(res, 200, {
          filename: path.basename(sampleFile),
          content,
          preview: {
            ...preview,
            rows,
            duplicateCount,
            newCount: rows.length - duplicateCount
          }
        });
      }

      if (method === 'POST' && pathname === '/api/import/preview') {
        const body = await readJSONBody(req);
        const rules = db.getRules();
        const preview = parseImportPreview(
          {
            filename: body.filename || 'statement.csv',
            content: body.content || '',
            mappingOverride: body.mappingOverride || null
          },
          rules
        );
        const existingHashes = db.findExistingImportHashes(preview.rows.map((r) => r.import_hash));
        const rows = preview.rows.map((r) => ({ ...r, isDuplicate: existingHashes.has(r.import_hash) }));
        const duplicateCount = rows.filter((r) => r.isDuplicate).length;
        return sendJSON(res, 200, {
          ...preview,
          rows,
          duplicateCount,
          newCount: rows.length - duplicateCount
        });
      }

      if (method === 'POST' && pathname === '/api/import/commit') {
        const body = await readJSONBody(req);
        let rows = body.rows;
        if (!Array.isArray(rows) && body.content) {
          const rules = db.getRules();
          const preview = parseImportPreview(
            {
              filename: body.filename || 'statement.csv',
              content: body.content,
              mappingOverride: body.mappingOverride || null
            },
            rules
          );
          rows = preview.rows;
        }
        const summary = db.commitImportedTransactions(rows || []);
        return sendJSON(res, 200, { summary, state: db.getFullState() });
      }

      // Savings Goals
      if (method === 'POST' && pathname === '/api/goals') {
        const body = await readJSONBody(req);
        const target_cents = parseAmountField(body.target_cents, body.target);
        const current_cents =
          body.current_cents !== undefined || (body.current !== undefined && String(body.current).trim() !== '')
            ? parseAmountField(body.current_cents, body.current)
            : 0;
        const per_paycheck_cents =
          body.per_paycheck_cents !== undefined ||
          (body.per_paycheck !== undefined && String(body.per_paycheck).trim() !== '')
            ? tryParseMoneyToCents(String(body.per_paycheck ?? body.per_paycheck_cents)) || 0
            : 0;
        const goal = db.upsertGoal({
          ...body,
          target_cents,
          current_cents,
          per_paycheck_cents
        });
        return sendJSON(res, 201, { goal, state: db.getFullState() });
      }

      const goalContribMatch = pathname.match(/^\/api\/goals\/(\d+)\/contribute$/);
      if (goalContribMatch && method === 'POST') {
        const body = await readJSONBody(req);
        const delta_cents = parseAmountField(body.amount_cents, body.amount);
        const goal = db.contributeToGoal(goalContribMatch[1], delta_cents);
        return sendJSON(res, 200, { goal, state: db.getFullState() });
      }

      const goalMatch = pathname.match(/^\/api\/goals\/(\d+)$/);
      if (goalMatch) {
        const id = goalMatch[1];
        if (method === 'PUT') {
          const body = await readJSONBody(req);
          const target_cents = parseAmountField(body.target_cents, body.target);
          const current_cents =
            body.current_cents !== undefined || body.current !== undefined
              ? parseAmountField(body.current_cents, body.current)
              : 0;
          const per_paycheck_cents =
            body.per_paycheck_cents !== undefined || body.per_paycheck !== undefined
              ? tryParseMoneyToCents(String(body.per_paycheck ?? body.per_paycheck_cents)) || 0
              : 0;
          const goal = db.upsertGoal({ ...body, target_cents, current_cents, per_paycheck_cents }, id);
          return sendJSON(res, 200, { goal, state: db.getFullState() });
        }
        if (method === 'DELETE') {
          db.deleteGoal(id);
          return sendJSON(res, 200, { state: db.getFullState() });
        }
      }

      // Category Rules
      if (method === 'POST' && pathname === '/api/rules') {
        const body = await readJSONBody(req);
        const result = db.upsertCategoryRule(body.pattern, body.category, body.applyToExisting !== false);
        return sendJSON(res, 201, { ...result, state: db.getFullState() });
      }

      const ruleMatch = pathname.match(/^\/api\/rules\/(\d+)$/);
      if (ruleMatch && method === 'DELETE') {
        db.deleteCategoryRule(ruleMatch[1]);
        return sendJSON(res, 200, { state: db.getFullState() });
      }

      // What-If Simulator
      if (method === 'POST' && pathname === '/api/forecast/what-if') {
        const body = await readJSONBody(req);
        const items = (Array.isArray(body.items) ? body.items : []).map((it) => ({
          ...it,
          amount_cents:
            it.amount_cents !== undefined
              ? Number.parseInt(it.amount_cents, 10)
              : tryParseMoneyToCents(String(it.amount || '0')) || 0
        }));
        const comparison = buildFinancialSnapshot({
          settings: db.getAllSettings(),
          incomes: db.getIncomes(),
          costs: db.getCosts(),
          goals: db.getGoals(),
          today: todayISO(),
          whatIfItems: items
        });
        return sendJSON(res, 200, comparison);
      }

      // Backup / Restore / Export
      if (method === 'GET' && pathname === '/api/export/backup.json') {
        const backup = db.exportBackupJSON();
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="cadence-backup-${todayISO()}.json"`,
          'Cache-Control': 'no-store'
        });
        return res.end(JSON.stringify(backup, null, 2));
      }

      if (method === 'GET' && pathname === '/api/export/transactions.csv') {
        const csv = db.exportTransactionsCSV();
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="cadence-transactions-${todayISO()}.csv"`,
          'Cache-Control': 'no-store'
        });
        return res.end(csv);
      }

      if (method === 'POST' && pathname === '/api/import/restore') {
        const body = await readJSONBody(req);
        const state = db.restoreBackupJSON(body.backup || body);
        return sendJSON(res, 200, { state });
      }

      // Demo & Reset
      if (method === 'POST' && pathname === '/api/demo') {
        const state = db.loadDemoData();
        return sendJSON(res, 200, { state });
      }

      if (method === 'POST' && pathname === '/api/reset') {
        const state = db.resetAllData();
        return sendJSON(res, 200, { state });
      }

      return sendJSON(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
    } catch (err) {
      const status = err.statusCode || 400;
      return sendJSON(res, status, { error: err.message || 'Request failed' });
    }
  };
}

module.exports = {
  createApiHandler
};
