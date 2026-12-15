'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  parseCSVPreview,
  parseOFX,
  parseImportPreview,
  detectRecurringCharges
} = require('../src/core/importers');

test('parseCSVPreview handles bank preamble, quoted descriptions, split debit/credit, and sign inversion', () => {
  const csv = [
    'Checking Account Summary',
    'Generated 2026-12-15',
    'Posted Date,Description,Debit,Credit',
    '12/14/2026,"TRADER JOES #104, MARKET","$84.50",',
    '12/11/2026,"GUSTO PAYROLL DEPOSIT",,"$2,450.00"',
    '12/10/2026,"BLUE BOTTLE COFFEE","$6.50",',
    '12/10/2026,"BLUE BOTTLE COFFEE","$6.50",'
  ].join('\n');

  const res = parseCSVPreview(csv);
  assert.equal(res.rows.length, 4);
  assert.equal(res.rows[0].posted_date, '2026-12-14');
  assert.equal(res.rows[0].description, 'TRADER JOES #104, MARKET');
  assert.equal(res.rows[0].amount_cents, -8450);
  assert.equal(res.rows[0].category, 'Groceries');
  assert.equal(res.rows[1].amount_cents, 245000);
  assert.equal(res.rows[1].category, 'Income');
  // Two identical same-day coffee rows must have distinct batch hashes so both import
  assert.notEqual(res.rows[2].import_hash, res.rows[3].import_hash);

  // Re-parsing with invertSign flips amounts cleanly
  const inverted = parseCSVPreview(csv, { ...res.mapping, invertSign: true });
  assert.equal(inverted.rows[0].amount_cents, 8450);
  assert.equal(inverted.rows[1].amount_cents, -245000);
});

test('parseOFX parses SGML OFX statement and uses FITID for stable deduplication', () => {
  const ofxContent = fs.readFileSync(
    path.join(__dirname, '../samples/sample-statement.ofx'),
    'utf8'
  );
  const res = parseImportPreview({ filename: 'sample-statement.ofx', content: ofxContent });
  assert.equal(res.format, 'ofx');
  assert.equal(res.rows.length, 4);
  assert.equal(res.rows[0].posted_date, '2026-12-11');
  assert.equal(res.rows[0].amount_cents, 245000);
  assert.equal(res.rows[0].external_id, 'OFX-20261211-01');

  // Same FITID produces identical import_hash
  const second = parseOFX(ofxContent);
  assert.equal(res.rows[0].import_hash, second.rows[0].import_hash);
});

test('detectRecurringCharges identifies unbudgeted monthly subscriptions and skips tracked costs', () => {
  const sampleCsv = fs.readFileSync(
    path.join(__dirname, '../samples/sample-bank-statement.csv'),
    'utf8'
  );
  const parsed = parseCSVPreview(sampleCsv);
  const suggestions = detectRecurringCharges(parsed.rows, [
    { name: 'Riverdale Apartments Rent' }
  ]);

  const names = suggestions.map((s) => s.name);
  assert.ok(names.some((n) => n.includes('STREAMLINE VIDEO')));
  assert.ok(names.some((n) => n.includes('CLOUD DRIVE')));
  assert.ok(!names.some((n) => n.includes('RIVERDALE APARTMENTS')));
  const streamline = suggestions.find((s) => s.name.includes('STREAMLINE VIDEO'));
  assert.equal(streamline.frequency, 'monthly');
  assert.equal(streamline.amount_cents, 1799);
});
