'use strict';

const crypto = require('node:crypto');
const { tryParseMoneyToCents } = require('./money');
const { isValidISODate, diffDaysISO } = require('./frequencies');

const DEFAULT_CATEGORY_RULES = [
  { pattern: 'payroll|direct dep|salary|paycheck|gusto|adp|intuit payroll', category: 'Income' },
  { pattern: 'rent|apartment|lease|mortgage|property mgmt|hoa', category: 'Housing' },
  { pattern: 'electric|water|sewer|gas bill|coned|pg&e|duke energy|comcast|xfinity|verizon|t-mobile|at&t|spectrum|internet', category: 'Utilities' },
  { pattern: 'trader joe|whole foods|kroger|safeway|aldi|wegmans|publix|heb|costco|walmart grocery|sprouts|market|grocery', category: 'Groceries' },
  { pattern: 'starbucks|blue bottle|chipotle|panera|doordash|uber eats|grubhub|cafe|coffee|bistro|pizza|restaurant|sushi|taco|mcdonald', category: 'Dining' },
  { pattern: 'uber|lyft|shell|chevron|exxon|bp|gas station|metro|transit|parking|autozone|brake|tire|geico|progressive|state farm', category: 'Transport' },
  { pattern: 'netflix|spotify|apple\\.com/bill|icloud|youtube|hulu|disney|adobe|openai|chatgpt|github|aws|playstation|xbox|gym|planet fitness', category: 'Subscriptions' },
  { pattern: 'cvs|walgreens|pharmacy|dental|clinic|hospital|medical|vision|quest diag', category: 'Health' },
  { pattern: 'amazon|amzn|target|best buy|ikea|home depot|lowe\'s|apple store|uniqlo', category: 'Shopping' },
  { pattern: 'student loan|navient|nelnet|sofi|credit card payment|chase card|amex payment', category: 'Debt' }
];

const MONTHS_SHORT = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

function stripBOM(text) {
  if (typeof text !== 'string') return '';
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function detectFormat(filename = '', rawText = '') {
  const clean = stripBOM(rawText).trim();
  const ext = String(filename).toLowerCase().split('.').pop();
  if (ext === 'ofx' || ext === 'qfx' || /<OFX>|OFXHEADER:/i.test(clean.slice(0, 600))) {
    return 'ofx';
  }
  if (ext === 'json' || clean.startsWith('{') || clean.startsWith('[')) {
    return 'json';
  }
  return 'csv';
}

function normalizeDescription(desc) {
  return String(desc || '')
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizeMerchantStem(desc) {
  return normalizeDescription(desc)
    .toLowerCase()
    .replace(/#\d+/g, '')
    .replace(/\b\d{4,}\b/g, '')
    .replace(/\b(pos|ach|debit|credit|card|purchase|pmt|payment|web|inc|llc)\b/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function categorizeDescription(description, customRules = [], amountCents = 0) {
  const desc = normalizeDescription(description);
  const allRules = [...(customRules || []), ...DEFAULT_CATEGORY_RULES];
  for (const rule of allRules) {
    if (!rule || !rule.pattern) continue;
    try {
      const re = new RegExp(rule.pattern, 'i');
      if (re.test(desc)) {
        return rule.category;
      }
    } catch {
      if (desc.toLowerCase().includes(String(rule.pattern).toLowerCase())) {
        return rule.category;
      }
    }
  }
  if (amountCents > 0) return 'Income';
  return 'Other';
}

function parseFlexibleDate(raw, dayFirst = false) {
  if (!raw) return null;
  let s = String(raw).trim();
  if (!s) return null;

  // Strip time suffix if present (e.g. "2026-11-15T12:30:00Z" or "11/15/2026 09:00")
  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(s)) {
    s = s.slice(0, 10);
  } else if (/\s+\d{1,2}:\d{2}/.test(s)) {
    s = s.replace(/\s+\d{1,2}:\d{2}(:\d{2})?(\s*[AP]M)?$/i, '').trim();
  }

  if (isValidISODate(s)) return s;

  // OFX YYYYMMDD...
  const ofxMatch = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ofxMatch) {
    const candidate = `${ofxMatch[1]}-${ofxMatch[2]}-${ofxMatch[3]}`;
    return isValidISODate(candidate) ? candidate : null;
  }

  // YYYY/MM/DD or YYYY.MM.DD
  let m = s.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (m) {
    const candidate = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    return isValidISODate(candidate) ? candidate : null;
  }

  // M/D/YYYY or D/M/YYYY (with / or -)
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (m) {
    const p1 = Number(m[1]);
    const p2 = Number(m[2]);
    let y = Number(m[3]);
    if (m[3].length === 2) {
      y += y >= 70 ? 1900 : 2000;
    }
    let month = p1;
    let day = p2;
    if (dayFirst || p1 > 12) {
      day = p1;
      month = p2;
    }
    const candidate = `${String(y).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return isValidISODate(candidate) ? candidate : null;
  }

  // DD-MMM-YYYY or DD MMM YYYY
  m = s.match(/^(\d{1,2})[-\s]([A-Za-z]+)[-\s](\d{2,4})$/);
  if (m) {
    const day = Number(m[1]);
    const mon = MONTHS_SHORT[m[2].toLowerCase()];
    let y = Number(m[3]);
    if (m[3].length === 2) y += y >= 70 ? 1900 : 2000;
    if (mon) {
      const candidate = `${String(y).padStart(4, '0')}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      return isValidISODate(candidate) ? candidate : null;
    }
  }

  // MMM D, YYYY
  m = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const mon = MONTHS_SHORT[m[1].toLowerCase()];
    const day = Number(m[2]);
    const y = Number(m[3]);
    if (mon) {
      const candidate = `${String(y).padStart(4, '0')}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      return isValidISODate(candidate) ? candidate : null;
    }
  }

  return null;
}

function detectCSVDelimiter(lines) {
  const sample = lines.slice(0, Math.min(8, lines.length)).join('\n');
  const candidates = [',', '\t', ';'];
  let best = ',';
  let bestScore = -1;
  for (const delim of candidates) {
    const counts = lines.slice(0, Math.min(6, lines.length)).map((l) => l.split(delim).length);
    const avg = counts.reduce((a, b) => a + b, 0) / Math.max(1, counts.length);
    if (avg > bestScore && sample.includes(delim)) {
      bestScore = avg;
      best = delim;
    }
  }
  return best;
}

function parseCSVRows(text, delimiter = ',') {
  const rows = [];
  let currentRow = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
  }
  return rows;
}

function findHeaderRowIndex(rows) {
  const headerKeywords = ['date', 'posted', 'description', 'merchant', 'payee', 'memo', 'amount', 'debit', 'credit'];
  let bestIdx = 0;
  let bestScore = -1;
  const limit = Math.min(10, rows.length);
  for (let i = 0; i < limit; i++) {
    const row = rows[i];
    if (row.length < 2) continue;
    let score = 0;
    for (const cell of row) {
      const lower = cell.toLowerCase();
      if (headerKeywords.some((kw) => lower.includes(kw))) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestScore > 0 ? bestIdx : 0;
}

function inferCSVMapping(headers) {
  const lower = headers.map((h) => h.toLowerCase().trim());
  const findCol = (patterns) => {
    for (const pat of patterns) {
      const idx = lower.findIndex((h) => pat.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const dateCol = findCol([/^posted\s*date$/, /^transaction\s*date$/, /^date$/, /date/]);
  const descCol = findCol([/^description$/, /^merchant$/, /^payee$/, /^name$/, /^memo$/, /desc|narr|memo|detail/]);
  const amountCol = findCol([/^amount$/, /^amt$/, /^transaction\s*amount$/, /amount/]);
  const debitCol = findCol([/^debit$/, /^withdrawal$/, /^outflow$/, /debit|withdraw/]);
  const creditCol = findCol([/^credit$/, /^deposit$/, /^inflow$/, /credit|deposit/]);
  const typeCol = findCol([/^type$/, /^transaction\s*type$/, /^dr\/cr$/]);
  const categoryCol = findCol([/^category$/, /^cat$/]);

  return {
    dateCol: dateCol !== -1 ? dateCol : 0,
    descCol: descCol !== -1 ? descCol : Math.min(1, headers.length - 1),
    amountCol: debitCol !== -1 && creditCol !== -1 && amountCol === -1 ? -1 : amountCol,
    debitCol,
    creditCol,
    typeCol,
    categoryCol,
    invertSign: false,
    dayFirst: false
  };
}

function computeImportHash({ externalId, posted_date, amount_cents, description, occurrenceIndex = 0 }) {
  const basis = externalId
    ? `fitid|${String(externalId).trim()}`
    : `${posted_date}|${amount_cents}|${normalizeDescription(description).toLowerCase()}|${occurrenceIndex}`;
  return crypto.createHash('sha256').update(basis).digest('hex');
}

function assignBatchHashes(rows) {
  const seenKeyCounts = new Map();
  return rows.map((row) => {
    if (row.external_id) {
      return {
        ...row,
        import_hash: computeImportHash({ externalId: row.external_id })
      };
    }
    const baseKey = `${row.posted_date}|${row.amount_cents}|${normalizeDescription(row.description).toLowerCase()}`;
    const idx = seenKeyCounts.get(baseKey) || 0;
    seenKeyCounts.set(baseKey, idx + 1);
    return {
      ...row,
      import_hash: computeImportHash({
        posted_date: row.posted_date,
        amount_cents: row.amount_cents,
        description: row.description,
        occurrenceIndex: idx
      })
    };
  });
}

function parseCSVPreview(rawText, mappingOverride = null, customRules = []) {
  const clean = stripBOM(rawText);
  const nonEmptyLines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (nonEmptyLines.length === 0) {
    return { format: 'csv', headers: [], mapping: {}, rows: [], skippedRows: [] };
  }

  const delimiter = detectCSVDelimiter(nonEmptyLines);
  const allRows = parseCSVRows(clean, delimiter);
  if (allRows.length < 2) {
    return { format: 'csv', headers: allRows[0] || [], mapping: {}, rows: [], skippedRows: [] };
  }

  const headerIdx = findHeaderRowIndex(allRows);
  const headers = allRows[headerIdx];
  const autoMap = inferCSVMapping(headers);
  const mapping = {
    ...autoMap,
    ...(mappingOverride || {})
  };

  const parsed = [];
  const skippedRows = [];

  for (let i = headerIdx + 1; i < allRows.length; i++) {
    const row = allRows[i];
    const rawDate = row[mapping.dateCol] || '';
    const posted_date = parseFlexibleDate(rawDate, Boolean(mapping.dayFirst));
    if (!posted_date) {
      skippedRows.push({ rowNumber: i + 1, reason: `Unrecognized date "${rawDate}"`, raw: row });
      continue;
    }

    const description = normalizeDescription(row[mapping.descCol] || 'Bank Transaction') || 'Bank Transaction';

    let amount_cents = null;
    if (mapping.amountCol !== -1 && mapping.amountCol != null && row[mapping.amountCol] !== undefined && row[mapping.amountCol] !== '') {
      amount_cents = tryParseMoneyToCents(row[mapping.amountCol]);
      if (amount_cents !== null && mapping.typeCol !== -1 && mapping.typeCol != null) {
        const t = String(row[mapping.typeCol] || '').toLowerCase();
        if (/(debit|withdrawal|dr|out|expense)/.test(t) && amount_cents > 0) {
          amount_cents = -amount_cents;
        } else if (/(credit|deposit|cr|in)/.test(t) && amount_cents < 0) {
          amount_cents = Math.abs(amount_cents);
        }
      }
    } else if (
      (mapping.debitCol !== -1 && mapping.debitCol != null) ||
      (mapping.creditCol !== -1 && mapping.creditCol != null)
    ) {
      const debitRaw = mapping.debitCol !== -1 && mapping.debitCol != null ? row[mapping.debitCol] : '';
      const creditRaw = mapping.creditCol !== -1 && mapping.creditCol != null ? row[mapping.creditCol] : '';
      const debitCents = debitRaw ? tryParseMoneyToCents(debitRaw) : 0;
      const creditCents = creditRaw ? tryParseMoneyToCents(creditRaw) : 0;
      if (debitCents !== null || creditCents !== null) {
        amount_cents = Math.abs(creditCents || 0) - Math.abs(debitCents || 0);
      }
    }

    if (amount_cents === null) {
      skippedRows.push({ rowNumber: i + 1, reason: 'Missing or invalid amount', raw: row });
      continue;
    }

    if (mapping.invertSign) {
      amount_cents = -amount_cents;
    }

    const explicitCategory =
      mapping.categoryCol !== -1 && mapping.categoryCol != null && row[mapping.categoryCol]
        ? String(row[mapping.categoryCol]).trim()
        : '';

    const category = explicitCategory || categorizeDescription(description, customRules, amount_cents);

    parsed.push({
      posted_date,
      description,
      amount_cents,
      category,
      source: 'csv',
      external_id: null
    });
  }

  return {
    format: 'csv',
    headers,
    mapping,
    rows: assignBatchHashes(parsed),
    skippedRows
  };
}

function extractOFXTag(block, tag) {
  // Supports both XML <TAG>value</TAG> and SGML <TAG>value\n
  const xmlRe = new RegExp(`<${tag}>([^<\\r\\n]*)</${tag}>`, 'i');
  const xmlMatch = block.match(xmlRe);
  if (xmlMatch) return xmlMatch[1].trim();
  const sgmlRe = new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i');
  const sgmlMatch = block.match(sgmlRe);
  return sgmlMatch ? sgmlMatch[1].trim() : '';
}

function parseOFX(rawText, customRules = []) {
  const clean = stripBOM(rawText);
  const blocks = clean.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>|$)/gi) || [];
  const parsed = [];
  const skippedRows = [];

  blocks.forEach((block, idx) => {
    const dtPosted = extractOFXTag(block, 'DTPOSTED');
    const trnAmt = extractOFXTag(block, 'TRNAMT');
    const fitId = extractOFXTag(block, 'FITID');
    const name = extractOFXTag(block, 'NAME');
    const memo = extractOFXTag(block, 'MEMO');
    const trnType = extractOFXTag(block, 'TRNTYPE');

    const posted_date = parseFlexibleDate(dtPosted);
    const amount_cents = tryParseMoneyToCents(trnAmt);

    if (!posted_date || amount_cents === null) {
      skippedRows.push({ rowNumber: idx + 1, reason: 'Invalid OFX DTPOSTED or TRNAMT' });
      return;
    }

    const description = normalizeDescription(
      name && memo && !name.toLowerCase().includes(memo.toLowerCase())
        ? `${name} — ${memo}`
        : name || memo || trnType || 'Bank Transaction'
    );

    const category = categorizeDescription(description, customRules, amount_cents);

    parsed.push({
      posted_date,
      description,
      amount_cents,
      category,
      source: 'ofx',
      external_id: fitId || null
    });
  });

  return {
    format: 'ofx',
    headers: ['Date', 'Description', 'Amount', 'FITID'],
    mapping: {},
    rows: assignBatchHashes(parsed),
    skippedRows
  };
}

function parseJSONImport(rawText, customRules = []) {
  const clean = stripBOM(rawText).trim();
  const data = JSON.parse(clean);
  const list = Array.isArray(data) ? data : Array.isArray(data.transactions) ? data.transactions : [];
  const parsed = [];
  const skippedRows = [];

  list.forEach((item, idx) => {
    const posted_date = parseFlexibleDate(item.posted_date || item.date || item.postedDate);
    let amount_cents = null;
    if (Number.isInteger(item.amount_cents)) {
      amount_cents = item.amount_cents;
    } else if (item.amount !== undefined) {
      amount_cents = tryParseMoneyToCents(item.amount);
    }
    const description = normalizeDescription(item.description || item.name || item.merchant || '');
    if (!posted_date || amount_cents === null || !description) {
      skippedRows.push({ rowNumber: idx + 1, reason: 'Missing date, amount, or description' });
      return;
    }
    const category = item.category || categorizeDescription(description, customRules, amount_cents);
    parsed.push({
      posted_date,
      description,
      amount_cents,
      category,
      source: 'json',
      external_id: item.external_id || item.fitid || null
    });
  });

  return {
    format: 'json',
    headers: ['Date', 'Description', 'Amount', 'Category'],
    mapping: {},
    rows: assignBatchHashes(parsed),
    skippedRows
  };
}

function parseImportPreview({ filename = '', content = '', mappingOverride = null }, customRules = []) {
  const fmt = detectFormat(filename, content);
  if (fmt === 'ofx') return parseOFX(content, customRules);
  if (fmt === 'json') return parseJSONImport(content, customRules);
  return parseCSVPreview(content, mappingOverride, customRules);
}

/**
 * Detect likely recurring charges from imported expense transactions that are not yet tracked in costs.
 */
function detectRecurringCharges(transactions = [], existingCosts = []) {
  const expenses = transactions
    .filter((t) => t.amount_cents < 0 && isValidISODate(t.posted_date))
    .sort((a, b) => a.posted_date.localeCompare(b.posted_date));

  const clusters = new Map();
  for (const tx of expenses) {
    const stem = normalizeMerchantStem(tx.description);
    if (!stem || stem.length < 3) continue;
    if (!clusters.has(stem)) clusters.set(stem, []);
    clusters.get(stem).push(tx);
  }

  const existingNames = existingCosts.map((c) => normalizeMerchantStem(c.name));
  const suggestions = [];

  for (const [stem, items] of clusters.entries()) {
    if (items.length < 2) continue;

    // Skip if user already tracks a cost matching this stem
    const alreadyTracked = existingNames.some(
      (n) => n && (n.includes(stem) || stem.includes(n))
    );
    if (alreadyTracked) continue;

    const intervals = [];
    for (let i = 1; i < items.length; i++) {
      const gap = diffDaysISO(items[i - 1].posted_date, items[i].posted_date);
      if (gap >= 4) intervals.push(gap);
    }
    if (intervals.length === 0) continue;

    intervals.sort((a, b) => a - b);
    const medianGap = intervals[Math.floor(intervals.length / 2)];

    let frequency = null;
    if (medianGap >= 5 && medianGap <= 9) frequency = 'weekly';
    else if (medianGap >= 12 && medianGap <= 17) frequency = 'biweekly';
    else if (medianGap >= 25 && medianGap <= 35) frequency = 'monthly';
    else if (medianGap >= 80 && medianGap <= 100) frequency = 'quarterly';
    else if (medianGap >= 345 && medianGap <= 385) frequency = 'annual';

    if (!frequency) continue;

    const absAmounts = items.map((x) => Math.abs(x.amount_cents));
    const avgCents = Math.round(absAmounts.reduce((a, b) => a + b, 0) / absAmounts.length);
    const maxDev = Math.max(...absAmounts.map((a) => Math.abs(a - avgCents)));
    // Only suggest if charge amounts are reasonably consistent (<= 25% variance or <= $5)
    if (avgCents > 0 && maxDev > Math.max(500, avgCents * 0.25)) continue;

    const latest = items[items.length - 1];
    suggestions.push({
      stem,
      name: latest.description,
      amount_cents: avgCents,
      frequency,
      category: latest.category || 'Subscriptions',
      occurrences: items.length,
      lastDate: latest.posted_date,
      medianIntervalDays: medianGap
    });
  }

  return suggestions.sort((a, b) => b.occurrences - a.occurrences || b.amount_cents - a.amount_cents);
}

module.exports = {
  DEFAULT_CATEGORY_RULES,
  detectFormat,
  categorizeDescription,
  parseFlexibleDate,
  parseCSVPreview,
  parseOFX,
  parseJSONImport,
  parseImportPreview,
  computeImportHash,
  detectRecurringCharges
};
