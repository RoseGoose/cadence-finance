'use strict';

const {
  isValidISODate,
  addDaysISO,
  occurrencesPerYear,
  generateOccurrences
} = require('./frequencies');

/**
 * Compute a recurring debt payoff schedule and required per-payment amount
 * given a starting balance, optional APR (in basis points), payment frequency,
 * first payment date, and target payoff date.
 */
function computeDebtPayoffPlan({
  balanceCents,
  aprBps = 0,
  frequency = 'monthly',
  intervalCount = 1,
  intervalUnit = 'months',
  firstPaymentDate,
  targetDate
}) {
  const balance = Number.parseInt(balanceCents, 10);
  if (!Number.isFinite(balance) || balance <= 0) {
    throw new Error('Total balance owed must be greater than $0.00');
  }

  const apr = Math.max(0, Number.parseInt(aprBps ?? 0, 10) || 0);
  if (!frequency || frequency === 'once') {
    throw new Error('Debt payoff frequency must be recurring');
  }
  if (!isValidISODate(firstPaymentDate)) {
    throw new Error('Valid first payment date is required');
  }
  if (!isValidISODate(targetDate)) {
    throw new Error('Valid target payoff date is required');
  }
  if (targetDate < firstPaymentDate) {
    throw new Error('Target payoff date must be on or after the first payment date');
  }

  const occs = generateOccurrences(
    {
      frequency,
      interval_count: intervalCount,
      interval_unit: intervalUnit,
      anchor_date: firstPaymentDate,
      amount_cents: 1,
      active: 1
    },
    firstPaymentDate,
    targetDate
  );

  const dates = occs.length > 0 ? occs.map((o) => o.date) : [firstPaymentDate];
  const n = dates.length;
  const periodsPerYear = occurrencesPerYear(frequency, intervalCount, intervalUnit) || 12;
  const periodicRate = apr > 0 ? (apr / 10000) / periodsPerYear : 0;

  let paymentCents;
  if (periodicRate <= 0) {
    paymentCents = Math.ceil(balance / n);
  } else {
    const denom = 1 - Math.pow(1 + periodicRate, -n);
    const raw = denom > 0 ? balance * (periodicRate / denom) : balance;
    paymentCents = Math.max(1, Math.ceil(raw));
  }

  let remaining = balance;
  let totalInterestCents = 0;
  const schedule = [];

  for (let i = 0; i < dates.length; i++) {
    if (remaining <= 0) break;
    const isLast = i === dates.length - 1;
    const interestCents = periodicRate > 0 ? Math.round(remaining * periodicRate) : 0;
    const dueWithInterest = remaining + interestCents;
    const actualPayment = isLast
      ? dueWithInterest
      : Math.min(paymentCents, dueWithInterest);
    const principalCents = actualPayment - interestCents;
    remaining = Math.max(0, dueWithInterest - actualPayment);
    totalInterestCents += interestCents;

    schedule.push({
      date: dates[i],
      paymentCents: actualPayment,
      interestCents,
      principalCents,
      remainingBalanceCents: remaining
    });
  }

  // If integer-cent rounding made the last payment slightly higher than paymentCents,
  // keep paymentCents representative of the regular installment.
  return {
    balanceCents: balance,
    aprBps: apr,
    frequency,
    intervalCount,
    intervalUnit,
    firstPaymentDate,
    targetDate,
    payoffDate: schedule[schedule.length - 1].date,
    paymentCents,
    paymentCount: schedule.length,
    totalInterestCents,
    totalPaidCents: balance + totalInterestCents,
    schedule
  };
}

/**
 * Simulate remaining debt payments for an active debt cost from its next due_date
 * through rangeEndISO, returning occurrences in [rangeStartISO, rangeEndISO].
 * Stops automatically once remaining balance hits $0.
 */
function simulateDebtOccurrencesInRange(cost, rangeStartISO, rangeEndISO) {
  const startBal = Math.max(0, Number.parseInt(cost?.debt_balance_cents ?? 0, 10) || 0);
  const pmtCents = Math.max(0, Number.parseInt(cost?.amount_cents ?? 0, 10) || 0);
  if (startBal <= 0 || pmtCents <= 0 || cost?.active === 0 || cost?.paid === 1) {
    return [];
  }

  const anchor = isValidISODate(cost.due_date) ? cost.due_date : rangeStartISO;
  const simStart = anchor < rangeStartISO ? anchor : rangeStartISO;
  if (simStart > rangeEndISO) return [];

  const occs = generateOccurrences(
    {
      ...cost,
      anchor_date: anchor,
      end_date: null
    },
    anchor,
    rangeEndISO
  );

  const apr = Math.max(0, Number.parseInt(cost.debt_apr_bps ?? 0, 10) || 0);
  const periodsPerYear =
    occurrencesPerYear(cost.frequency, cost.interval_count, cost.interval_unit) || 12;
  const periodicRate = apr > 0 ? (apr / 10000) / periodsPerYear : 0;

  let remaining = startBal;
  const results = [];

  for (const occ of occs) {
    if (remaining <= 0) break;
    const interestCents = periodicRate > 0 ? Math.round(remaining * periodicRate) : 0;
    const dueWithInterest = remaining + interestCents;
    const actualPayment = Math.min(pmtCents, dueWithInterest);
    remaining = Math.max(0, dueWithInterest - actualPayment);

    if (occ.date >= rangeStartISO && occ.date <= rangeEndISO) {
      results.push({
        date: occ.date,
        amount_cents: actualPayment,
        interest_cents: interestCents,
        remaining_balance_cents: remaining
      });
    }
  }

  return results;
}

/**
 * Estimate remaining payments count and projected payoff date for an active debt cost.
 */
function estimateDebtPayoffSummary(cost, today) {
  const startBal = Math.max(0, Number.parseInt(cost?.debt_balance_cents ?? 0, 10) || 0);
  const pmtCents = Math.max(0, Number.parseInt(cost?.amount_cents ?? 0, 10) || 0);
  if (startBal <= 0) {
    return {
      paymentsRemaining: 0,
      estimatedPayoffDate: cost?.due_date || today
    };
  }
  if (pmtCents <= 0) {
    return {
      paymentsRemaining: null,
      estimatedPayoffDate: cost?.debt_target_date || null
    };
  }

  const anchor = isValidISODate(cost.due_date) ? cost.due_date : today;
  const horizonEnd = addDaysISO(anchor, 3650); // 10-year cap
  const occs = generateOccurrences(
    {
      ...cost,
      anchor_date: anchor,
      end_date: null
    },
    anchor,
    horizonEnd
  );

  const apr = Math.max(0, Number.parseInt(cost.debt_apr_bps ?? 0, 10) || 0);
  const periodsPerYear =
    occurrencesPerYear(cost.frequency, cost.interval_count, cost.interval_unit) || 12;
  const periodicRate = apr > 0 ? (apr / 10000) / periodsPerYear : 0;

  let remaining = startBal;
  let count = 0;
  let lastDate = anchor;

  for (const occ of occs) {
    if (remaining <= 0) break;
    const interestCents = periodicRate > 0 ? Math.round(remaining * periodicRate) : 0;
    const dueWithInterest = remaining + interestCents;
    if (pmtCents <= interestCents && periodicRate > 0) {
      // Payment does not cover interest
      return {
        paymentsRemaining: null,
        estimatedPayoffDate: null
      };
    }
    const actualPayment = Math.min(pmtCents, dueWithInterest);
    remaining = Math.max(0, dueWithInterest - actualPayment);
    count += 1;
    lastDate = occ.date;
  }

  return {
    paymentsRemaining: count,
    estimatedPayoffDate: remaining === 0 ? lastDate : cost?.debt_target_date || null
  };
}

module.exports = {
  computeDebtPayoffPlan,
  simulateDebtOccurrencesInRange,
  estimateDebtPayoffSummary
};
