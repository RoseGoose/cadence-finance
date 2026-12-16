'use strict';

const {
  todayISO,
  addDaysISO,
  diffDaysISO,
  describeFrequency,
  occurrencesPerYear,
  toAnnualCents,
  toMonthlyCents,
  toPerPaycheckCents,
  generateOccurrences,
  getCurrentPayPeriod,
  detectBonusPaycheckMonths
} = require('./frequencies');
const {
  simulateDebtOccurrencesInRange,
  estimateDebtPayoffSummary
} = require('./debt');

const HOUSING_KEYWORDS = ['rent', 'mortgage', 'hoa', 'housing', 'lease'];

function computeGoalPerPaycheckCents(goal, paySpec, today) {
  const remaining = Math.max(0, (goal.target_cents || 0) - (goal.current_cents || 0));
  if (remaining === 0) return 0;

  if (goal.per_paycheck_cents && goal.per_paycheck_cents > 0) {
    return Math.min(remaining, goal.per_paycheck_cents);
  }

  if (goal.target_date) {
    const days = Math.max(14, diffDaysISO(today, goal.target_date));
    const payPerYear = paySpec
      ? occurrencesPerYear(paySpec.frequency, paySpec.interval_count, paySpec.interval_unit)
      : 26;
    const paychecksLeft = Math.max(1, Math.round((days / 365) * payPerYear));
    return Math.min(remaining, Math.ceil(remaining / paychecksLeft));
  }

  return 0;
}

function buildCoreSnapshot({ settings, incomes, costs, goals, today }) {
  const activeIncomes = (incomes || []).filter((i) => i.active !== 0 && i.active !== false);
  const primaryIncome =
    activeIncomes.find((i) => i.is_primary === 1 || i.is_primary === true) ||
    activeIncomes.find((i) => i.frequency !== 'once') ||
    activeIncomes[0] ||
    null;

  const paySpec = primaryIncome || {
    frequency: 'biweekly',
    interval_count: 1,
    interval_unit: 'months',
    amount_cents: 0,
    anchor_date: today
  };

  const payPeriod = getCurrentPayPeriod(paySpec, today);
  const payPerYear = occurrencesPerYear(paySpec.frequency, paySpec.interval_count, paySpec.interval_unit) || 26;

  // Income normalization
  let monthlyIncomeCents = 0;
  let annualIncomeCents = 0;
  let paycheckCents = primaryIncome ? primaryIncome.amount_cents : 0;

  for (const inc of activeIncomes) {
    if (inc.frequency === 'once') {
      // One-time income occurring in the current pay period adds to this period's cash
      if (inc.anchor_date >= payPeriod.periodStartISO && inc.anchor_date < payPeriod.nextPaydayISO) {
        if (!primaryIncome || inc.id !== primaryIncome.id) {
          paycheckCents += inc.amount_cents;
        }
      }
    } else {
      monthlyIncomeCents += toMonthlyCents(inc.amount_cents, inc.frequency, inc.interval_count, inc.interval_unit);
      annualIncomeCents += toAnnualCents(inc.amount_cents, inc.frequency, inc.interval_count, inc.interval_unit);
      if (primaryIncome && inc.id !== primaryIncome.id) {
        paycheckCents += toPerPaycheckCents(inc.amount_cents, inc, paySpec);
      }
    }
  }

  const activeCosts = (costs || []).filter((c) => c.active !== 0 && c.active !== false);

  let recurringReservePerPaycheckCents = 0;
  let oneTimeThisPeriodCents = 0;
  let monthlyEssentialCents = 0;
  let monthlyFlexibleCents = 0;
  let recurringCostCount = 0;
  let oneTimeUnpaidCount = 0;
  let subscriptionMonthlyCents = 0;
  let subscriptionCount = 0;

  const enrichedCosts = activeCosts.map((c) => {
    const isOneTime = c.cost_type === 'once' || c.frequency === 'once';
    const perPaycheckCents = isOneTime ? 0 : toPerPaycheckCents(c.amount_cents, c, paySpec);
    const monthlyEquivalentCents = isOneTime
      ? 0
      : toMonthlyCents(c.amount_cents, c.frequency, c.interval_count, c.interval_unit);
    const annualEquivalentCents = isOneTime
      ? 0
      : toAnnualCents(c.amount_cents, c.frequency, c.interval_count, c.interval_unit);

    if (isOneTime) {
      if (!c.paid) {
        oneTimeUnpaidCount += 1;
        if (c.due_date >= payPeriod.periodStartISO && c.due_date < payPeriod.nextPaydayISO) {
          oneTimeThisPeriodCents += c.amount_cents;
        }
      }
    } else {
      recurringCostCount += 1;
      recurringReservePerPaycheckCents += perPaycheckCents;
      if (c.is_essential !== 0 && c.is_essential !== false) {
        monthlyEssentialCents += monthlyEquivalentCents;
      } else {
        monthlyFlexibleCents += monthlyEquivalentCents;
      }

      const catLower = String(c.category || '').toLowerCase();
      const nameLower = String(c.name || '').toLowerCase();
      const isHousing = HOUSING_KEYWORDS.some((kw) => catLower.includes(kw) || nameLower.includes(kw));
      if (catLower.includes('sub') || (!isHousing && c.is_essential === 0)) {
        subscriptionCount += 1;
        subscriptionMonthlyCents += monthlyEquivalentCents;
      }
    }

    let debtInfo = {};
    if (c.is_debt === 1) {
      const remainingCents = Math.max(0, Number.parseInt(c.debt_balance_cents ?? 0, 10) || 0);
      const originalCents = Math.max(
        remainingCents,
        Number.parseInt(c.debt_original_cents ?? remainingCents, 10) || remainingCents
      );
      const paidCents = Math.max(0, originalCents - remainingCents);
      const progressPct =
        originalCents > 0 ? Math.min(100, Math.round((paidCents / originalCents) * 100)) : 100;
      const est = estimateDebtPayoffSummary(c, today);
      debtInfo = {
        isDebt: true,
        debtRemainingCents: remainingCents,
        debtOriginalCents: originalCents,
        debtPaidCents: paidCents,
        debtProgressPct: progressPct,
        debtAprBps: Math.max(0, Number.parseInt(c.debt_apr_bps ?? 0, 10) || 0),
        debtTargetDate: c.debt_target_date || null,
        paymentsRemaining: est.paymentsRemaining,
        estimatedPayoffDate: est.estimatedPayoffDate
      };
    }

    return {
      ...c,
      ...debtInfo,
      perPaycheckCents,
      monthlyEquivalentCents,
      annualEquivalentCents,
      frequencyLabel: isOneTime
        ? 'One-Time'
        : describeFrequency(c.frequency, c.interval_count, c.interval_unit)
    };
  });

  // Savings goals per-paycheck allocation
  let goalsPerPaycheckCents = 0;
  const enrichedGoals = (goals || []).map((g) => {
    const perPay = computeGoalPerPaycheckCents(g, paySpec, today);
    goalsPerPaycheckCents += perPay;
    const pct = g.target_cents > 0 ? Math.min(100, Math.round((g.current_cents / g.target_cents) * 100)) : 0;
    return {
      ...g,
      perPaycheckCents: perPay,
      progressPct: pct
    };
  });

  const safeToSpendPerPaycheckCents =
    paycheckCents - recurringReservePerPaycheckCents - oneTimeThisPeriodCents - goalsPerPaycheckCents;
  const dailySafeToSpendCents = Math.floor(
    Math.max(0, safeToSpendPerPaycheckCents) / Math.max(1, payPeriod.daysRemaining)
  );

  // 50/30/20 Health Breakdown (normalized monthly)
  const monthlyRecurringCostsCents = monthlyEssentialCents + monthlyFlexibleCents;
  const monthlySurplusCents = monthlyIncomeCents - monthlyRecurringCostsCents;
  const needsPct = monthlyIncomeCents > 0 ? Math.round((monthlyEssentialCents / monthlyIncomeCents) * 100) : 0;
  const wantsPct = monthlyIncomeCents > 0 ? Math.round((monthlyFlexibleCents / monthlyIncomeCents) * 100) : 0;
  const savingsPct = monthlyIncomeCents > 0 ? Math.round((monthlySurplusCents / monthlyIncomeCents) * 100) : 0;

  // 90-day daily cashflow projection
  const horizonDays = 90;
  const startBalanceCents = Number.parseInt(settings?.starting_balance_cents ?? '0', 10) || 0;
  const safetyBufferCents = Number.parseInt(settings?.safety_buffer_cents ?? '50000', 10) || 0;
  const endDateISO = addDaysISO(today, horizonDays);

  const eventsByDate = new Map();
  const addEvent = (date, event) => {
    if (!eventsByDate.has(date)) eventsByDate.set(date, []);
    eventsByDate.get(date).push(event);
  };

  for (const inc of activeIncomes) {
    const occs = generateOccurrences(inc, today, endDateISO);
    for (const occ of occs) {
      addEvent(occ.date, {
        type: 'income',
        id: inc.id,
        name: inc.name,
        amountCents: occ.amount_cents,
        frequency: inc.frequency
      });
    }
  }

  for (const c of activeCosts) {
    const occs =
      c.is_debt === 1
        ? simulateDebtOccurrencesInRange(c, today, endDateISO)
        : generateOccurrences({ ...c, anchor_date: c.due_date }, today, endDateISO);
    for (const occ of occs) {
      addEvent(occ.date, {
        type: 'cost',
        id: c.id,
        name: c.name,
        category: c.category,
        costType: c.cost_type,
        isDebt: c.is_debt === 1,
        isEssential: c.is_essential !== 0,
        amountCents: occ.amount_cents,
        frequency: c.frequency
      });
    }
  }

  let runningBalance = startBalanceCents;
  let lowestBalanceCents = startBalanceCents;
  let lowestBalanceDate = today;
  let firstBelowBufferDate = startBalanceCents < safetyBufferCents ? today : null;
  let firstNegativeDate = startBalanceCents < 0 ? today : null;

  const runwayDays = [];
  for (let i = 0; i <= horizonDays; i++) {
    const date = addDaysISO(today, i);
    const dayEvents = eventsByDate.get(date) || [];
    let deltaCents = 0;
    for (const ev of dayEvents) {
      deltaCents += ev.type === 'income' ? ev.amountCents : -ev.amountCents;
    }
    runningBalance += deltaCents;

    if (runningBalance < lowestBalanceCents) {
      lowestBalanceCents = runningBalance;
      lowestBalanceDate = date;
    }
    if (!firstBelowBufferDate && runningBalance < safetyBufferCents) {
      firstBelowBufferDate = date;
    }
    if (!firstNegativeDate && runningBalance < 0) {
      firstNegativeDate = date;
    }

    runwayDays.push({
      dayIndex: i,
      date,
      balanceCents: runningBalance,
      deltaCents,
      events: dayEvents
    });
  }

  // Upcoming 45 days chronological schedule
  const upcoming45End = addDaysISO(today, 45);
  const upcomingEvents = [];
  for (const day of runwayDays) {
    if (day.date > upcoming45End) break;
    for (const ev of day.events) {
      upcomingEvents.push({
        ...ev,
        date: day.date,
        daysAway: day.dayIndex
      });
    }
  }

  // Bonus paycheck months
  const bonusMonths = detectBonusPaycheckMonths(primaryIncome, today, 12);

  const activeDebts = enrichedCosts.filter((c) => c.isDebt);
  const debtTotalRemainingCents = activeDebts.reduce((s, d) => s + (d.debtRemainingCents || 0), 0);
  const debtTotalOriginalCents = activeDebts.reduce((s, d) => s + (d.debtOriginalCents || 0), 0);
  const debtTotalPaidCents = Math.max(0, debtTotalOriginalCents - debtTotalRemainingCents);
  const debtOverallProgressPct =
    debtTotalOriginalCents > 0
      ? Math.min(100, Math.round((debtTotalPaidCents / debtTotalOriginalCents) * 100))
      : 0;

  return {
    today,
    payPeriod,
    paySummary: {
      hasPrimaryIncome: Boolean(primaryIncome),
      primaryId: primaryIncome ? primaryIncome.id : null,
      name: primaryIncome ? primaryIncome.name : 'Primary Paycheck',
      amountCents: primaryIncome ? primaryIncome.amount_cents : 0,
      frequency: paySpec.frequency,
      frequencyLabel: describeFrequency(paySpec.frequency, paySpec.interval_count, paySpec.interval_unit),
      anchorDate: paySpec.anchor_date || today,
      paychecksPerYear: payPerYear,
      monthlyIncomeCents,
      annualIncomeCents
    },
    balancing: {
      startingBalanceCents: startBalanceCents,
      safetyBufferCents,
      paycheckCents,
      recurringReservePerPaycheckCents,
      oneTimeThisPeriodCents,
      goalsPerPaycheckCents,
      safeToSpendPerPaycheckCents,
      dailySafeToSpendCents
    },
    health503020: {
      monthlyIncomeCents,
      monthlyEssentialCents,
      monthlyFlexibleCents,
      monthlySurplusCents,
      needsPct,
      wantsPct,
      savingsPct
    },
    subscriptionAudit: {
      count: subscriptionCount,
      monthlyCents: subscriptionMonthlyCents,
      annualCents: subscriptionMonthlyCents * 12
    },
    debtSummary: {
      count: activeDebts.length,
      totalRemainingCents: debtTotalRemainingCents,
      totalOriginalCents: debtTotalOriginalCents,
      totalPaidCents: debtTotalPaidCents,
      overallProgressPct: debtOverallProgressPct,
      debts: activeDebts.map((d) => ({
        id: d.id,
        name: d.name,
        category: d.category,
        amountCents: d.amount_cents,
        remainingCents: d.debtRemainingCents,
        originalCents: d.debtOriginalCents,
        paidCents: d.debtPaidCents,
        progressPct: d.debtProgressPct,
        aprBps: d.debtAprBps,
        targetDate: d.debtTargetDate,
        estimatedPayoffDate: d.estimatedPayoffDate,
        paymentsRemaining: d.paymentsRemaining,
        frequencyLabel: d.frequencyLabel,
        dueDate: d.due_date
      }))
    },
    runwaySummary: {
      startingBalanceCents: startBalanceCents,
      endingBalance90dCents: runningBalance,
      net90dChangeCents: runningBalance - startBalanceCents,
      lowestBalanceCents,
      lowestBalanceDate,
      firstBelowBufferDate,
      firstNegativeDate
    },
    runwayDays,
    upcomingEvents,
    bonusMonths,
    enrichedCosts,
    enrichedGoals,
    counts: {
      activeIncomes: activeIncomes.length,
      recurringCosts: recurringCostCount,
      oneTimeUnpaidCosts: oneTimeUnpaidCount,
      activeDebts: activeDebts.length
    }
  };
}

function buildFinancialSnapshot({
  settings,
  incomes,
  costs,
  goals,
  today = todayISO(),
  whatIfItems = []
}) {
  const baseline = buildCoreSnapshot({ settings, incomes, costs, goals, today });

  if (!Array.isArray(whatIfItems) || whatIfItems.length === 0) {
    return baseline;
  }

  // Merge hypothetical What-If items into incomes or costs
  const simIncomes = [...(incomes || [])];
  const simCosts = [...(costs || [])];

  whatIfItems.forEach((item, idx) => {
    if (!item || item.enabled === false) return;
    const simId = -1000 - idx;
    if (item.kind === 'income') {
      simIncomes.push({
        id: simId,
        name: item.name || 'What-If Income',
        amount_cents: Math.abs(Number(item.amount_cents) || 0),
        frequency: item.frequency || 'biweekly',
        interval_count: item.interval_count || 1,
        interval_unit: item.interval_unit || 'months',
        anchor_date: item.date || today,
        is_primary: 0,
        active: 1
      });
    } else {
      const freq = item.cost_type === 'once' ? 'once' : item.frequency || 'monthly';
      simCosts.push({
        id: simId,
        name: item.name || 'What-If Expense',
        amount_cents: Math.abs(Number(item.amount_cents) || 0),
        cost_type: freq === 'once' ? 'once' : 'recurring',
        frequency: freq,
        interval_count: item.interval_count || 1,
        interval_unit: item.interval_unit || 'months',
        due_date: item.date || today,
        category: item.category || 'What-If',
        is_essential: item.is_essential ? 1 : 0,
        paid: 0,
        active: 1
      });
    }
  });

  const simulated = buildCoreSnapshot({
    settings,
    incomes: simIncomes,
    costs: simCosts,
    goals,
    today
  });

  return {
    baseline,
    simulated,
    deltas: {
      safeToSpendPerPaycheckCents:
        simulated.balancing.safeToSpendPerPaycheckCents - baseline.balancing.safeToSpendPerPaycheckCents,
      endingBalance90dCents:
        simulated.runwaySummary.endingBalance90dCents - baseline.runwaySummary.endingBalance90dCents,
      lowestBalanceCents:
        simulated.runwaySummary.lowestBalanceCents - baseline.runwaySummary.lowestBalanceCents,
      monthlySurplusCents:
        simulated.health503020.monthlySurplusCents - baseline.health503020.monthlySurplusCents
    }
  };
}

module.exports = {
  buildFinancialSnapshot,
  computeGoalPerPaycheckCents
};
