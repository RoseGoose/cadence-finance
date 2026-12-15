'use strict';

/**
 * Integer-cent monetary parsing and formatting.
 * Never multiplies IEEE-754 floats by 100 to avoid precision drift.
 */

const CURRENCY_LOCALES = {
  USD: 'en-US',
  EUR: 'en-IE',
  GBP: 'en-GB',
  CAD: 'en-CA',
  AUD: 'en-AU'
};

/**
 * Parse a monetary value (string or number) into exact integer cents.
 * Supports:
 * - "$2,450.00" -> 245000
 * - "($45.20)" -> -4520
 * - "-12.9" -> -1290
 * - "1,234" -> 123400
 * - "1.234,56" (European comma decimal) -> 123456
 * - "19.99" -> 1999
 * - "123.456" (rounds half-away-from-zero to 12346)
 */
function parseMoneyToCents(raw) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      throw new Error('Invalid monetary amount: non-finite number');
    }
    raw = raw.toString();
  }

  if (typeof raw !== 'string') {
    throw new Error('Invalid monetary amount: expected string or number');
  }

  let s = raw.trim();
  if (!s) {
    throw new Error('Invalid monetary amount: empty string');
  }

  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1).trim();
  }

  // Strip currency symbols, spaces, and non-breaking spaces
  s = s.replace(/[\s\u00A0$£€¥₩₹CADUSDR]/gi, (match) => {
    // Only strip known currency tokens/symbols/spaces; keep digits, +, -, ., ,
    if (/^[\s\u00A0$£€¥₩₹]$/.test(match)) return '';
    return match;
  });
  // Clean common currency codes at start/end (USD, CAD, EUR, GBP, AUD)
  s = s.replace(/^(USD|CAD|EUR|GBP|AUD)\s*/i, '').replace(/\s*(USD|CAD|EUR|GBP|AUD)$/i, '');
  s = s.replace(/[\s\u00A0]/g, '');

  if (!s) {
    throw new Error(`Invalid monetary amount: "${raw}"`);
  }

  // Handle leading or trailing sign
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1);
  } else if (s.endsWith('+')) {
    s = s.slice(0, -1);
  }

  // Remove any remaining currency symbols if embedded after sign like "-$45.20"
  s = s.replace(/[$£€¥₩₹]/g, '');

  if (!/^\d[\d.,]*$/.test(s)) {
    throw new Error(`Invalid monetary amount: "${raw}"`);
  }

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let decimalSep = null;

  if (lastDot !== -1 && lastComma !== -1) {
    // Both present: whichever appears last is the decimal separator
    decimalSep = lastComma > lastDot ? ',' : '.';
  } else if (lastComma !== -1) {
    // Only commas present
    const commaCount = (s.match(/,/g) || []).length;
    const afterLast = s.slice(lastComma + 1);
    if (commaCount === 1 && afterLast.length !== 3) {
      // Single comma with 1, 2, or >=4 trailing digits -> treat as decimal (e.g. "1234,56" or "12,9")
      decimalSep = ',';
    } else if (commaCount === 1 && afterLast.length === 3) {
      // Could be "1,234" thousands grouping -> treat as grouping
      decimalSep = null;
    } else {
      // Multiple commas like "1,234,567" -> thousands grouping
      decimalSep = null;
    }
  } else if (lastDot !== -1) {
    const dotCount = (s.match(/\./g) || []).length;
    const afterLast = s.slice(lastDot + 1);
    if (dotCount === 1) {
      decimalSep = '.';
    } else {
      // Multiple dots like "1.234.567" -> thousands grouping unless last group has != 3 digits
      decimalSep = afterLast.length !== 3 ? '.' : null;
    }
  }

  let intPart = '';
  let fracPart = '';

  if (decimalSep) {
    const idx = s.lastIndexOf(decimalSep);
    intPart = s.slice(0, idx).replace(/[.,]/g, '');
    fracPart = s.slice(idx + 1).replace(/[.,]/g, '');
  } else {
    intPart = s.replace(/[.,]/g, '');
    fracPart = '';
  }

  if (!intPart && !fracPart) {
    throw new Error(`Invalid monetary amount: "${raw}"`);
  }

  const intVal = intPart ? Number(intPart) : 0;
  if (!Number.isSafeInteger(intVal)) {
    throw new Error(`Monetary amount exceeds safe integer range: "${raw}"`);
  }

  let centsFromFrac = 0;
  let carry = 0;
  if (fracPart.length === 0) {
    centsFromFrac = 0;
  } else if (fracPart.length === 1) {
    centsFromFrac = Number(fracPart) * 10;
  } else if (fracPart.length === 2) {
    centsFromFrac = Number(fracPart);
  } else {
    centsFromFrac = Number(fracPart.slice(0, 2));
    const thirdDigit = Number(fracPart[2]);
    if (thirdDigit >= 5) {
      centsFromFrac += 1;
      if (centsFromFrac >= 100) {
        centsFromFrac -= 100;
        carry = 1;
      }
    }
  }

  const totalAbs = (intVal + carry) * 100 + centsFromFrac;
  if (!Number.isSafeInteger(totalAbs)) {
    throw new Error(`Monetary amount exceeds safe integer range: "${raw}"`);
  }

  if (totalAbs === 0) return 0;
  return negative ? -totalAbs : totalAbs;
}

function tryParseMoneyToCents(raw) {
  try {
    return parseMoneyToCents(raw);
  } catch {
    return null;
  }
}

function formatCents(cents, options = {}) {
  const {
    currency = 'USD',
    showPlus = false,
    compact = false
  } = options;

  const num = Number.isFinite(cents) ? Math.round(cents) : 0;
  const absDollars = Math.abs(num) / 100;
  const locale = CURRENCY_LOCALES[currency] || 'en-US';

  let formatted;
  if (compact && absDollars >= 1000) {
    formatted = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      notation: 'compact',
      maximumFractionDigits: 1
    }).format(absDollars);
  } else {
    formatted = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(absDollars);
  }

  if (num < 0) return `-${formatted}`;
  if (num > 0 && showPlus) return `+${formatted}`;
  return formatted;
}

function centsToInputString(cents) {
  const num = Number.isFinite(cents) ? Math.round(cents) : 0;
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${frac}`;
}

module.exports = {
  parseMoneyToCents,
  tryParseMoneyToCents,
  formatCents,
  centsToInputString
};
