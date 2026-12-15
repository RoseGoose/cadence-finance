'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const { createCadenceServer } = require('../src/main/server');

async function apiReq(baseUrl, reqPath, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = { ...(options.headers || {}) };
  if (method !== 'GET' && !options.omitCsrf) {
    headers['X-Cadence-Client'] = 'desktop-ui';
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('SQLite repository and HTTP API complete full paycheck, cost, import, What-If, and backup lifecycle', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const srv = createCadenceServer({ host: '127.0.0.1', port: 0, dbPath });
  const info = await srv.start();
  const baseUrl = info.url;

  try {
    // 1. CSRF rejection check
    const noCsrf = await apiReq(baseUrl, '/api/onboarding/complete', {
      method: 'POST',
      body: {},
      omitCsrf: true
    });
    assert.equal(noCsrf.status, 403);

    // 2. Initial state opens un-onboarded
    const initial = await apiReq(baseUrl, '/api/state');
    assert.equal(initial.status, 200);
    assert.equal(initial.data.settings.onboarding_completed, '0');

    // 3. Save Step 1 Pay Setup
    const payRes = await apiReq(baseUrl, '/api/onboarding/pay', {
      method: 'POST',
      body: {
        amount: '2450.00',
        frequency: 'biweekly',
        anchor_date: initial.data.today,
        starting_balance: '1850.00',
        completeOnboarding: false
      }
    });
    assert.equal(payRes.status, 200);
    assert.equal(payRes.data.stream.amount_cents, 245000);
    assert.equal(payRes.data.state.settings.onboarding_completed, '0');

    // 4. Add recurring and one-time costs in Step 2
    const recRes = await apiReq(baseUrl, '/api/costs', {
      method: 'POST',
      body: {
        name: 'Apartment Rent',
        amount: '1450.00',
        cost_type: 'recurring',
        frequency: 'monthly',
        due_date: initial.data.today,
        category: 'Housing',
        is_essential: 1
      }
    });
    assert.equal(recRes.status, 201);

    const onceRes = await apiReq(baseUrl, '/api/costs', {
      method: 'POST',
      body: {
        name: 'Brake Pads',
        amount: '320.00',
        cost_type: 'once',
        frequency: 'once',
        due_date: initial.data.today,
        category: 'Transport',
        is_essential: 1
      }
    });
    assert.equal(onceRes.status, 201);

    // Complete onboarding
    const compRes = await apiReq(baseUrl, '/api/onboarding/complete', { method: 'POST', body: {} });
    assert.equal(compRes.data.state.settings.onboarding_completed, '1');
    // Monthly $1450 -> $669.23 (66923 cents) per biweekly paycheck; + $320 one-time this period
    assert.equal(compRes.data.state.snapshot.balancing.recurringReservePerPaycheckCents, 66923);
    assert.equal(compRes.data.state.snapshot.balancing.oneTimeThisPeriodCents, 32000);

    // 5. Mark one-time and recurring costs paid
    const payOnce = await apiReq(baseUrl, `/api/costs/${onceRes.data.cost.id}/pay`, {
      method: 'POST',
      body: { paid_date: initial.data.today }
    });
    assert.equal(payOnce.status, 200);
    assert.equal(payOnce.data.cost.paid, 1);

    const payRec = await apiReq(baseUrl, `/api/costs/${recRes.data.cost.id}/pay`, {
      method: 'POST',
      body: { paid_date: initial.data.today }
    });
    assert.equal(payRec.status, 200);
    assert.notEqual(payRec.data.cost.due_date, initial.data.today);

    // 6. Sample CSV import + idempotent duplicate protection on re-import
    const sampleRes = await apiReq(baseUrl, '/api/import/sample?type=csv');
    assert.equal(sampleRes.status, 200);
    assert.equal(sampleRes.data.preview.rows.length, 25);

    const commit1 = await apiReq(baseUrl, '/api/import/commit', {
      method: 'POST',
      body: { rows: sampleRes.data.preview.rows }
    });
    assert.equal(commit1.status, 200);
    assert.equal(commit1.data.summary.inserted, 25);
    assert.equal(commit1.data.summary.skippedDuplicates, 0);

    const preview2 = await apiReq(baseUrl, '/api/import/preview', {
      method: 'POST',
      body: { filename: sampleRes.data.filename, content: sampleRes.data.content }
    });
    assert.equal(preview2.data.duplicateCount, 25);
    assert.equal(preview2.data.newCount, 0);

    const commit2 = await apiReq(baseUrl, '/api/import/commit', {
      method: 'POST',
      body: { rows: preview2.data.rows }
    });
    assert.equal(commit2.data.summary.inserted, 0);
    assert.equal(commit2.data.summary.skippedDuplicates, 25);

    // 7. What-If simulation
    const whatIf = await apiReq(baseUrl, '/api/forecast/what-if', {
      method: 'POST',
      body: {
        items: [
          {
            kind: 'cost',
            cost_type: 'recurring',
            name: 'New Car Payment',
            amount: '400.00',
            frequency: 'monthly',
            date: initial.data.today
          }
        ]
      }
    });
    assert.equal(whatIf.status, 200);
    assert.ok(whatIf.data.deltas.safeToSpendPerPaycheckCents < 0);
    assert.ok(whatIf.data.deltas.endingBalance90dCents < 0);

    // 8. Backup, reset, and restore round-trip
    const backupHttp = await fetch(`${baseUrl}/api/export/backup.json`);
    const backup = await backupHttp.json();
    assert.equal(backup.app, 'cadence-finance');
    assert.ok(backup.transactions.length >= 27);

    const resetRes = await apiReq(baseUrl, '/api/reset', { method: 'POST', body: {} });
    assert.equal(resetRes.data.state.settings.onboarding_completed, '0');
    assert.equal(resetRes.data.state.transactions.length, 0);

    const restoreRes = await apiReq(baseUrl, '/api/import/restore', {
      method: 'POST',
      body: { backup }
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.data.state.settings.onboarding_completed, '1');
    assert.ok(restoreRes.data.state.transactions.length >= 27);
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
