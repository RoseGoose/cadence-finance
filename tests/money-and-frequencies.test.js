'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { parseMoneyToCents, formatCents } = require('../src/core/money');
const {
  addMonthsClampedISO,
  toPerPaycheckCents,
  generateOccurrences,
  getCurrentPayPeriod,
  detectBonusPaycheckMonths,
  describeFrequency
} = require('../src/core/frequencies');

test('parseMoneyToCents handles formatted, negative, European, and precision edge cases', () => {
  assert.equal(parseMoneyToCents('$2,450.00'), 245000);
  assert.equal(parseMoneyToCents('($45.20)'), -4520);
  assert.equal(parseMoneyToCents('-12.9'), -1290);
  assert.equal(parseMoneyToCents('19.99'), 1999);
  assert.equal(parseMoneyToCents('1,234'), 123400);
  assert.equal(parseMoneyToCents('1.234,56'), 123456);
  assert.equal(parseMoneyToCents('10.125'), 1013);
  assert.equal(parseMoneyToCents(0), 0);
  assert.throws(() => parseMoneyToCents('abc'));
});

test('formatCents formats integer cents cleanly', () => {
  assert.equal(formatCents(245000), '$2,450.00');
  assert.equal(formatCents(-4520), '-$45.20');
  assert.equal(formatCents(12500, { showPlus: true }), '+$125.00');
});

test('addMonthsClampedISO clamps end-of-month dates without drifting back', () => {
  assert.equal(addMonthsClampedISO('2026-01-31', 1, 31), '2026-02-28');
  assert.equal(addMonthsClampedISO('2026-01-31', 2, 31), '2026-03-31');
  assert.equal(addMonthsClampedISO('2024-01-31', 1, 31), '2024-02-29');
});

test('toPerPaycheckCents normalizes irregular and custom frequencies against paycheck cycle', () => {
  const biweeklyPay = { frequency: 'biweekly', interval_count: 1, interval_unit: 'months' };
  // $1,500/mo = $18,000/yr / 26 = $692.31 -> 69231 cents
  assert.equal(toPerPaycheckCents(150000, { frequency: 'monthly' }, biweeklyPay), 69231);
  // $100/week -> $200 per biweekly paycheck
  assert.equal(toPerPaycheckCents(10000, { frequency: 'weekly' }, biweeklyPay), 20000);
  // Custom every 4 weeks ($400) -> $200 per biweekly paycheck
  assert.equal(
    toPerPaycheckCents(40000, { frequency: 'custom', interval_count: 4, interval_unit: 'weeks' }, biweeklyPay),
    20000
  );
  assert.equal(describeFrequency('custom', 3, 'weeks'), 'Every 3 weeks');
});

test('generateOccurrences and getCurrentPayPeriod handle recurring and one-time schedules', () => {
  const pay = {
    amount_cents: 245000,
    frequency: 'biweekly',
    anchor_date: '2026-12-18'
  };
  const period = getCurrentPayPeriod(pay, '2026-12-15');
  assert.equal(period.periodStartISO, '2026-12-04');
  assert.equal(period.nextPaydayISO, '2026-12-18');
  assert.equal(period.daysRemaining, 3);

  const semimonthly = generateOccurrences(
    { amount_cents: 100000, frequency: 'semimonthly', anchor_date: '2026-02-01' },
    '2026-02-01',
    '2026-03-20'
  );
  assert.deepEqual(
    semimonthly.map((o) => o.date),
    ['2026-02-01', '2026-02-16', '2026-03-01', '2026-03-16']
  );

  const bonuses = detectBonusPaycheckMonths(pay, '2026-12-01', 12);
  assert.ok(bonuses.length >= 2);
  assert.equal(bonuses[0].paycheckCount, 3);
  assert.equal(bonuses[0].extraCents, 245000);
});
