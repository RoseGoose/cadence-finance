'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');

const { computeDebtPayoffPlan, simulateDebtOccurrencesInRange } = require('../src/core/debt');
const { buildFinancialSnapshot } = require('../src/core/forecast');
const { CadenceDB } = require('../src/main/db');
const { createApiHandler } = require('../src/main/api');

test('computeDebtPayoffPlan calculates exact 0% APR monthly payments for $1,300', () => {
  const plan = computeDebtPayoffPlan({
    balanceCents: 130000,
    aprBps: 0,
    frequency: 'monthly',
    firstPaymentDate: '2026-01-15',
    targetDate: '2026-06-15'
  });

  // Jan 15, Feb 15, Mar 15, Apr 15, May 15, Jun 15 -> 6 payments
  assert.equal(plan.paymentCount, 6);
  assert.equal(plan.paymentCents, Math.ceil(130000 / 6)); // 21667 ($216.67)
  assert.equal(plan.totalInterestCents, 0);
  assert.equal(plan.payoffDate, '2026-06-15');
  assert.equal(plan.schedule[plan.schedule.length - 1].remainingBalanceCents, 0);

  const sumPaid = plan.schedule.reduce((s, p) => s + p.paymentCents, 0);
  assert.equal(sumPaid, 130000);
});

test('computeDebtPayoffPlan amortizes with APR % and reaches $0 balance on target date', () => {
  const plan = computeDebtPayoffPlan({
    balanceCents: 130000,
    aprBps: 1800, // 18.00% APR (1.5% monthly)
    frequency: 'monthly',
    firstPaymentDate: '2026-01-01',
    targetDate: '2026-06-01'
  });

  assert.equal(plan.paymentCount, 6);
  assert.ok(plan.paymentCents > Math.ceil(130000 / 6));
  assert.ok(plan.totalInterestCents > 0);
  assert.equal(plan.schedule[plan.schedule.length - 1].remainingBalanceCents, 0);

  const sumPrincipal = plan.schedule.reduce((s, p) => s + p.principalCents, 0);
  assert.equal(sumPrincipal, 130000);
});

test('simulateDebtOccurrencesInRange stops generating payments after payoff', () => {
  const occs = simulateDebtOccurrencesInRange(
    {
      is_debt: 1,
      amount_cents: 50000,
      debt_balance_cents: 120000,
      debt_apr_bps: 0,
      frequency: 'monthly',
      interval_count: 1,
      interval_unit: 'months',
      due_date: '2026-01-10',
      active: 1,
      paid: 0
    },
    '2026-01-01',
    '2026-06-01'
  );

  // $1,200 at $500/mo -> 3 payments: $500, $500, $200
  assert.equal(occs.length, 3);
  assert.deepEqual(
    occs.map((o) => [o.date, o.amount_cents]),
    [
      ['2026-01-10', 50000],
      ['2026-02-10', 50000],
      ['2026-03-10', 20000]
    ]
  );
});

test('CadenceDB markCostPaid decrements debt balance and retires bill at $0', () => {
  const db = new CadenceDB(':memory:');
  db.savePaySetup({
    name: 'Paycheck',
    amount_cents: 250000,
    frequency: 'biweekly',
    anchor_date: '2026-01-02',
    starting_balance_cents: 300000,
    completeOnboarding: true
  });

  const debt = db.createCost({
    name: 'Credit Card Debt',
    is_debt: 1,
    debt_balance_cents: 130000,
    debt_apr_bps: 0,
    frequency: 'monthly',
    due_date: '2026-01-15',
    debt_target_date: '2026-03-15',
    category: 'Debt'
  });

  // Jan 15, Feb 15, Mar 15 -> 3 payments of ceil(130000/3) = 43334
  assert.equal(debt.is_debt, 1);
  assert.equal(debt.amount_cents, 43334);
  assert.equal(debt.debt_balance_cents, 130000);

  // Payment 1
  const after1 = db.markCostPaid(debt.id, '2026-01-15');
  assert.equal(after1.debt_balance_cents, 130000 - 43334);
  assert.equal(after1.due_date, '2026-02-15');
  assert.equal(after1.paid, 0);
  assert.equal(after1.active, 1);

  // Payment 2
  const after2 = db.markCostPaid(debt.id, '2026-02-15');
  assert.equal(after2.debt_balance_cents, 130000 - 86668);
  assert.equal(after2.due_date, '2026-03-15');
  assert.equal(after2.paid, 0);

  // Payment 3 (final remainder 43332) -> retires
  const after3 = db.markCostPaid(debt.id, '2026-03-15');
  assert.equal(after3.debt_balance_cents, 0);
  assert.equal(after3.paid, 1);
  assert.equal(after3.active, 0);

  // Starting balance decreased by exact total $1,300.00
  const startBal = Number.parseInt(db.getSetting('starting_balance_cents'), 10);
  assert.equal(startBal, 300000 - 130000);

  // Snapshot no longer shows retired debt in debtSummary
  const state = db.getFullState('2026-03-16');
  assert.equal(state.snapshot.debtSummary.count, 0);

  db.close();
});

test('Forecast plots debt payments in 90-day runway and stops after payoff', () => {
  const snap = buildFinancialSnapshot({
    settings: { starting_balance_cents: '200000', safety_buffer_cents: '50000' },
    incomes: [],
    costs: [
      {
        id: 1,
        name: 'Short Debt',
        amount_cents: 65000,
        cost_type: 'recurring',
        frequency: 'monthly',
        interval_count: 1,
        interval_unit: 'months',
        due_date: '2026-01-15',
        category: 'Debt',
        is_essential: 1,
        paid: 0,
        active: 1,
        is_debt: 1,
        debt_balance_cents: 130000,
        debt_original_cents: 130000,
        debt_apr_bps: 0,
        debt_target_date: '2026-02-15'
      }
    ],
    goals: [],
    today: '2026-01-01'
  });

  assert.equal(snap.debtSummary.count, 1);
  assert.equal(snap.debtSummary.totalRemainingCents, 130000);
  // 90 days from 2026-01-01 goes to 2026-04-01, but debt pays off in 2 payments (Jan 15 & Feb 15), NOT Mar 15!
  const debtEvents = snap.runwayDays.flatMap((d) => d.events.map((e) => ({ date: d.date, ...e })));
  assert.equal(debtEvents.length, 2);
  assert.equal(debtEvents[0].date, '2026-01-15');
  assert.equal(debtEvents[1].date, '2026-02-15');
  assert.equal(snap.runwaySummary.endingBalance90dCents, 200000 - 130000);
});

test('POST /api/debts/preview and POST /api/costs create debt plan via HTTP API', async () => {
  const db = new CadenceDB(':memory:');
  const apiHandler = createApiHandler(db, { samplesDir: path.join(__dirname, '..', 'samples') });

  const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    apiHandler(req, res, urlObj);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const prevRes = await fetch(`${baseUrl}/api/debts/preview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Cadence-Client': 'desktop-ui'
      },
      body: JSON.stringify({
        balance: '1300.00',
        apr: '0',
        frequency: 'biweekly',
        first_payment_date: '2026-01-09',
        target_date: '2026-04-03'
      })
    });
    assert.equal(prevRes.status, 200);
    const prevData = await prevRes.json();
    assert.equal(prevData.plan.paymentCount, 7);
    assert.equal(prevData.plan.paymentCents, Math.ceil(130000 / 7));

    const createRes = await fetch(`${baseUrl}/api/costs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Cadence-Client': 'desktop-ui'
      },
      body: JSON.stringify({
        name: 'Medical Bill Payoff',
        is_debt: 1,
        debt_balance: '1300.00',
        debt_apr: '0',
        frequency: 'biweekly',
        due_date: '2026-01-09',
        debt_target_date: '2026-04-03',
        category: 'Debt'
      })
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.cost.is_debt, 1);
    assert.equal(created.cost.amount_cents, Math.ceil(130000 / 7));
    assert.equal(created.state.snapshot.debtSummary.count, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
