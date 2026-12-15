'use strict';

/**
 * Pure UTC YYYY-MM-DD calendar date math and flexible frequency normalization.
 * All date operations stay strictly in UTC to prevent local DST shifts.
 */

const FREQUENCY_LABELS = {
  once: 'One-Time',
  daily: 'Daily',
  weekly: 'Weekly',
  biweekly: 'Every 2 Weeks',
  semimonthly: 'Twice a Month',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  semiannual: 'Every 6 Months',
  annual: 'Yearly',
  custom: 'Custom'
};

const VALID_FREQUENCIES = new Set(Object.keys(FREQUENCY_LABELS));
const VALID_INTERVAL_UNITS = new Set(['days', 'weeks', 'months']);

function todayISO() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isValidISODate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return false;
  }
  const [y, m, d] = str.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function parseISOParts(iso) {
  if (!isValidISODate(iso)) {
    throw new Error(`Invalid ISO calendar date: "${iso}"`);
  }
  const [year, month, day] = iso.split('-').map(Number);
  return { year, month, day };
}

function formatISOParts(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function daysInMonthUTC(year, month1Based) {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function addDaysISO(iso, days) {
  const { year, month, day } = parseISOParts(iso);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return formatISOParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function addMonthsClampedISO(iso, monthsDelta, preferredDay = null) {
  const { year, month, day } = parseISOParts(iso);
  const targetDay = preferredDay != null ? preferredDay : day;
  const totalMonths = year * 12 + (month - 1) + monthsDelta;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12 + 12) % 12 + 1;
  const maxDay = daysInMonthUTC(targetYear, targetMonth);
  return formatISOParts(targetYear, targetMonth, Math.min(targetDay, maxDay));
}

function diffDaysISO(startISO, endISO) {
  const a = parseISOParts(startISO);
  const b = parseISOParts(endISO);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / 86400000);
}

function formatShortDate(iso) {
  if (!isValidISODate(iso)) return iso || '';
  const { year, month, day } = parseISOParts(iso);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  });
}

function formatLongDate(iso) {
  if (!isValidISODate(iso)) return iso || '';
  const { year, month, day } = parseISOParts(iso);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

function nextWeekdayISO(fromISO, targetWeekday = 5) {
  // targetWeekday: 0=Sun .. 5=Fri
  const { year, month, day } = parseISOParts(fromISO);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  let delta = (targetWeekday - dow + 7) % 7;
  if (delta === 0) delta = 7;
  return addDaysISO(fromISO, delta);
}

function describeFrequency(frequency, intervalCount = 1, intervalUnit = 'months') {
  if (frequency === 'custom') {
    const n = Math.max(1, Number(intervalCount) || 1);
    const unit = VALID_INTERVAL_UNITS.has(intervalUnit) ? intervalUnit : 'months';
    const singular = unit.slice(0, -1);
    if (n === 1) {
      return unit === 'days' ? 'Daily' : unit === 'weeks' ? 'Weekly' : 'Monthly';
    }
    return `Every ${n} ${n === 1 ? singular : unit}`;
  }
  return FREQUENCY_LABELS[frequency] || 'Monthly';
}

function occurrencesPerYear(frequency, intervalCount = 1, intervalUnit = 'months') {
  switch (frequency) {
    case 'once':
      return 0;
    case 'daily':
      return 365;
    case 'weekly':
      return 52;
    case 'biweekly':
      return 26;
    case 'semimonthly':
      return 24;
    case 'monthly':
      return 12;
    case 'quarterly':
      return 4;
    case 'semiannual':
      return 2;
    case 'annual':
      return 1;
    case 'custom': {
      const n = Math.max(1, Number(intervalCount) || 1);
      const unit = VALID_INTERVAL_UNITS.has(intervalUnit) ? intervalUnit : 'months';
      if (unit === 'days') return 365 / n;
      if (unit === 'weeks') return 52 / n;
      return 12 / n;
    }
    default:
      return 12;
  }
}

function toAnnualCents(amountCents, frequency, intervalCount = 1, intervalUnit = 'months') {
  if (frequency === 'once') return 0;
  const perYear = occurrencesPerYear(frequency, intervalCount, intervalUnit);
  return Math.round(amountCents * perYear);
}

function toMonthlyCents(amountCents, frequency, intervalCount = 1, intervalUnit = 'months') {
  if (frequency === 'once') return 0;
  return Math.round(toAnnualCents(amountCents, frequency, intervalCount, intervalUnit) / 12);
}

function toPerPaycheckCents(amountCents, itemSpec, paySpec) {
  if (!itemSpec || itemSpec.frequency === 'once') return 0;
  const payPerYear = paySpec
    ? occurrencesPerYear(paySpec.frequency, paySpec.interval_count, paySpec.interval_unit)
    : 26;
  if (!payPerYear || payPerYear <= 0) return 0;
  const itemAnnual = toAnnualCents(
    amountCents,
    itemSpec.frequency,
    itemSpec.interval_count,
    itemSpec.interval_unit
  );
  return Math.round(itemAnnual / payPerYear);
}

function semimonthlyPairForMonth(year, month1Based, anchorDay) {
  const maxDay = daysInMonthUTC(year, month1Based);
  const secondDay = anchorDay <= 15 ? anchorDay + 15 : anchorDay - 15;
  const days = [Math.min(anchorDay, maxDay), Math.min(secondDay, maxDay)].sort((a, b) => a - b);
  // Deduplicate in rare edge cases
  const unique = days[0] === days[1] ? [days[0]] : days;
  return unique.map((d) => formatISOParts(year, month1Based, d));
}

/**
 * Generate all occurrence dates in [rangeStartISO, rangeEndISO] inclusive.
 * Steps both backward and forward from anchorDate so periods bracketing today are accurate.
 */
function generateOccurrences(item, rangeStartISO, rangeEndISO) {
  if (!item || !isValidISODate(rangeStartISO) || !isValidISODate(rangeEndISO)) {
    return [];
  }
  if (rangeStartISO > rangeEndISO) return [];
  if (item.active === 0 || item.active === false) return [];

  const freq = item.frequency || 'monthly';
  const anchorISO = isValidISODate(item.anchor_date)
    ? item.anchor_date
    : isValidISODate(item.due_date)
      ? item.due_date
      : rangeStartISO;

  const endLimitISO =
    item.end_date && isValidISODate(item.end_date) && item.end_date < rangeEndISO
      ? item.end_date
      : rangeEndISO;

  if (freq === 'once') {
    if (item.paid === 1 || item.paid === true) return [];
    if (anchorISO >= rangeStartISO && anchorISO <= endLimitISO) {
      return [{ date: anchorISO, amount_cents: item.amount_cents }];
    }
    return [];
  }

  const results = [];
  const intervalCount = Math.max(1, Number(item.interval_count) || 1);
  const intervalUnit = VALID_INTERVAL_UNITS.has(item.interval_unit) ? item.interval_unit : 'months';
  const { day: anchorDay } = parseISOParts(anchorISO);

  if (freq === 'semimonthly') {
    const startParts = parseISOParts(rangeStartISO);
    const endParts = parseISOParts(endLimitISO);
    let mIndex = startParts.year * 12 + (startParts.month - 1);
    const endMIndex = endParts.year * 12 + (endParts.month - 1);
    while (mIndex <= endMIndex) {
      const y = Math.floor(mIndex / 12);
      const m = (mIndex % 12) + 1;
      for (const dtISO of semimonthlyPairForMonth(y, m, anchorDay)) {
        if (dtISO >= rangeStartISO && dtISO <= endLimitISO) {
          results.push({ date: dtISO, amount_cents: item.amount_cents });
        }
      }
      mIndex += 1;
    }
    return results;
  }

  let stepType = 'days';
  let stepAmount = 1;
  if (freq === 'daily') {
    stepType = 'days';
    stepAmount = 1;
  } else if (freq === 'weekly') {
    stepType = 'days';
    stepAmount = 7;
  } else if (freq === 'biweekly') {
    stepType = 'days';
    stepAmount = 14;
  } else if (freq === 'monthly') {
    stepType = 'months';
    stepAmount = 1;
  } else if (freq === 'quarterly') {
    stepType = 'months';
    stepAmount = 3;
  } else if (freq === 'semiannual') {
    stepType = 'months';
    stepAmount = 6;
  } else if (freq === 'annual') {
    stepType = 'months';
    stepAmount = 12;
  } else if (freq === 'custom') {
    if (intervalUnit === 'days') {
      stepType = 'days';
      stepAmount = intervalCount;
    } else if (intervalUnit === 'weeks') {
      stepType = 'days';
      stepAmount = intervalCount * 7;
    } else {
      stepType = 'months';
      stepAmount = intervalCount;
    }
  }

  // Find starting step k relative to anchorISO
  let k = 0;
  const maxIterations = 5000;
  let iter = 0;

  const atStep = (stepIndex) =>
    stepType === 'days'
      ? addDaysISO(anchorISO, stepIndex * stepAmount)
      : addMonthsClampedISO(anchorISO, stepIndex * stepAmount, anchorDay);

  // Jump close to rangeStartISO for efficiency
  if (stepType === 'days') {
    const diff = diffDaysISO(anchorISO, rangeStartISO);
    k = Math.floor(diff / stepAmount) - 1;
  } else {
    const aParts = parseISOParts(anchorISO);
    const sParts = parseISOParts(rangeStartISO);
    const monthsDiff = (sParts.year - aParts.year) * 12 + (sParts.month - aParts.month);
    k = Math.floor(monthsDiff / stepAmount) - 1;
  }

  while (atStep(k) > rangeStartISO && iter < maxIterations) {
    k -= 1;
    iter += 1;
  }
  while (atStep(k) < rangeStartISO && iter < maxIterations) {
    k += 1;
    iter += 1;
  }

  while (iter < maxIterations) {
    const d = atStep(k);
    if (d > endLimitISO) break;
    if (d >= rangeStartISO) {
      results.push({ date: d, amount_cents: item.amount_cents });
    }
    k += 1;
    iter += 1;
  }

  return results;
}

function getNextOccurrenceAfter(item, afterDateISO) {
  if (!item || item.frequency === 'once') return null;
  const endHorizon = addDaysISO(afterDateISO, 400);
  const occs = generateOccurrences(item, addDaysISO(afterDateISO, 1), endHorizon);
  return occs.length > 0 ? occs[0].date : null;
}

/**
 * Determine the active pay period [periodStartISO, nextPaydayISO) containing referenceDateISO.
 */
function getCurrentPayPeriod(primaryIncome, referenceDateISO) {
  if (!primaryIncome || primaryIncome.frequency === 'once') {
    const start = referenceDateISO;
    const end = addDaysISO(referenceDateISO, 14);
    return {
      periodStartISO: start,
      nextPaydayISO: end,
      daysRemaining: 14,
      daysInPeriod: 14
    };
  }

  const windowStart = addDaysISO(referenceDateISO, -400);
  const windowEnd = addDaysISO(referenceDateISO, 400);
  const occs = generateOccurrences(primaryIncome, windowStart, windowEnd);

  let prevPayday = null;
  let nextPayday = null;

  for (const occ of occs) {
    if (occ.date <= referenceDateISO) {
      prevPayday = occ.date;
    } else {
      nextPayday = occ.date;
      break;
    }
  }

  if (!prevPayday) prevPayday = referenceDateISO;
  if (!nextPayday) nextPayday = addDaysISO(referenceDateISO, 14);

  const daysInPeriod = Math.max(1, diffDaysISO(prevPayday, nextPayday));
  const daysRemaining = Math.max(1, diffDaysISO(referenceDateISO, nextPayday));

  return {
    periodStartISO: prevPayday,
    nextPaydayISO: nextPayday,
    daysRemaining,
    daysInPeriod
  };
}

/**
 * Detect upcoming "bonus paycheck" months (e.g. 3-paycheck months for biweekly, 5-paycheck months for weekly).
 */
function detectBonusPaycheckMonths(primaryIncome, startISO, monthsAhead = 12) {
  if (!primaryIncome) return [];
  const freq = primaryIncome.frequency;
  if (freq !== 'biweekly' && freq !== 'weekly') return [];

  const threshold = freq === 'biweekly' ? 3 : 5;
  const standardCount = freq === 'biweekly' ? 2 : 4;
  const startParts = parseISOParts(startISO);
  const rangeStart = formatISOParts(startParts.year, startParts.month, 1);
  const rangeEnd = addMonthsClampedISO(rangeStart, monthsAhead, 28);
  const endParts = parseISOParts(rangeEnd);
  const lastDay = daysInMonthUTC(endParts.year, endParts.month);
  const fullEnd = formatISOParts(endParts.year, endParts.month, lastDay);

  const occs = generateOccurrences(primaryIncome, rangeStart, fullEnd);
  const byMonth = new Map();

  for (const occ of occs) {
    const monthKey = occ.date.slice(0, 7);
    if (!byMonth.has(monthKey)) byMonth.set(monthKey, []);
    byMonth.get(monthKey).push(occ.date);
  }

  const bonuses = [];
  for (const [monthKey, dates] of byMonth.entries()) {
    if (dates.length >= threshold) {
      const [y, m] = monthKey.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, 1));
      const label = dt.toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC'
      });
      bonuses.push({
        monthKey,
        label,
        paycheckCount: dates.length,
        extraCents: (dates.length - standardCount) * primaryIncome.amount_cents,
        dates
      });
    }
  }

  return bonuses;
}

module.exports = {
  FREQUENCY_LABELS,
  VALID_FREQUENCIES,
  VALID_INTERVAL_UNITS,
  todayISO,
  isValidISODate,
  addDaysISO,
  addMonthsClampedISO,
  diffDaysISO,
  formatShortDate,
  formatLongDate,
  nextWeekdayISO,
  describeFrequency,
  occurrencesPerYear,
  toAnnualCents,
  toMonthlyCents,
  toPerPaycheckCents,
  generateOccurrences,
  getNextOccurrenceAfter,
  getCurrentPayPeriod,
  detectBonusPaycheckMonths
};
