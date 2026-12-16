(function (global) {
  'use strict';

  const CURRENCY_LOCALES = {
    USD: 'en-US',
    EUR: 'en-IE',
    GBP: 'en-GB',
    CAD: 'en-CA',
    AUD: 'en-AU'
  };

  function parseMoneyInputToCents(raw) {
    if (raw === null || raw === undefined) return null;
    let s = String(raw).trim();
    if (!s) return null;
    let negative = false;
    if (s.startsWith('(') && s.endsWith(')')) {
      negative = true;
      s = s.slice(1, -1).trim();
    }
    s = s.replace(/[$\s£€¥,\u00A0]/g, '');
    if (s.startsWith('-')) {
      negative = !negative;
      s = s.slice(1);
    } else if (s.startsWith('+')) {
      s = s.slice(1);
    }
    if (!/^\d*(\.\d*)?$/.test(s) || s === '' || s === '.') return null;
    const parts = s.split('.');
    const intPart = parts[0] ? Number(parts[0]) : 0;
    const fracRaw = parts[1] || '';
    let centsFrac = 0;
    let carry = 0;
    if (fracRaw.length === 1) centsFrac = Number(fracRaw) * 10;
    else if (fracRaw.length >= 2) {
      centsFrac = Number(fracRaw.slice(0, 2));
      if (fracRaw.length >= 3 && Number(fracRaw[2]) >= 5) {
        centsFrac += 1;
        if (centsFrac >= 100) {
          centsFrac -= 100;
          carry = 1;
        }
      }
    }
    const total = (intPart + carry) * 100 + centsFrac;
    if (!Number.isSafeInteger(total)) return null;
    if (total === 0) return 0;
    return negative ? -total : total;
  }

  function formatCents(cents, { currency = 'USD', showPlus = false } = {}) {
    const num = Number.isFinite(cents) ? Math.round(cents) : 0;
    const abs = Math.abs(num) / 100;
    const locale = CURRENCY_LOCALES[currency] || 'en-US';
    const str = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(abs);
    if (num < 0) return `-${str}`;
    if (num > 0 && showPlus) return `+${str}`;
    return str;
  }

  function centsToDecimalString(cents) {
    const num = Number.isFinite(cents) ? Math.round(cents) : 0;
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num);
    return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
  }

  function occurrencesPerYear(freq, count = 1, unit = 'months') {
    const n = Math.max(1, Number(count) || 1);
    switch (freq) {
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
      case 'custom':
        if (unit === 'days') return 365 / n;
        if (unit === 'weeks') return 52 / n;
        return 12 / n;
      default:
        return 12;
    }
  }

  function toPerPaycheckCents(amountCents, costFreq, costCount, costUnit, payFreq, payCount, payUnit) {
    if (costFreq === 'once') return 0;
    const costPerYr = occurrencesPerYear(costFreq, costCount, costUnit);
    const payPerYr = occurrencesPerYear(payFreq || 'biweekly', payCount || 1, payUnit || 'months') || 26;
    return Math.round((amountCents * costPerYr) / payPerYr);
  }

  function formatShortDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC'
    });
  }

  async function request(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = { ...(options.headers || {}) };
    if (method !== 'GET' && method !== 'HEAD') {
      headers['X-Cadence-Client'] = 'desktop-ui';
    }
    if (options.body !== undefined && typeof options.body !== 'string') {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(path, {
      ...options,
      method,
      headers,
      body:
        options.body !== undefined && typeof options.body !== 'string'
          ? JSON.stringify(options.body)
          : options.body
    });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { error: text };
    }
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  const api = {
    getState: () => request('./api/state'),
    savePaySetup: (body) => request('./api/onboarding/pay', { method: 'POST', body }),
    completeOnboarding: () => request('./api/onboarding/complete', { method: 'POST', body: {} }),
    updateSettings: (body) => request('./api/settings', { method: 'POST', body }),
    createIncome: (body) => request('./api/incomes', { method: 'POST', body }),
    updateIncome: (id, body) => request(`./api/incomes/${id}`, { method: 'PUT', body }),
    deleteIncome: (id) => request(`./api/incomes/${id}`, { method: 'DELETE' }),
    createCost: (body) => request('./api/costs', { method: 'POST', body }),
    updateCost: (id, body) => request(`./api/costs/${id}`, { method: 'PUT', body }),
    markCostPaid: (id, paid_date) => request(`./api/costs/${id}/pay`, { method: 'POST', body: { paid_date } }),
    deleteCost: (id) => request(`./api/costs/${id}`, { method: 'DELETE' }),
    previewDebtPlan: (body) => request('./api/debts/preview', { method: 'POST', body }),
    createTransaction: (body) => request('./api/transactions', { method: 'POST', body }),
    updateTransaction: (id, body) => request(`./api/transactions/${id}`, { method: 'PUT', body }),
    deleteTransaction: (id) => request(`./api/transactions/${id}`, { method: 'DELETE' }),
    loadSampleImport: (type) => request(`./api/import/sample?type=${encodeURIComponent(type)}`),
    previewImport: (body) => request('./api/import/preview', { method: 'POST', body }),
    commitImport: (body) => request('./api/import/commit', { method: 'POST', body }),
    createGoal: (body) => request('./api/goals', { method: 'POST', body }),
    updateGoal: (id, body) => request(`./api/goals/${id}`, { method: 'PUT', body }),
    contributeGoal: (id, amount) => request(`./api/goals/${id}/contribute`, { method: 'POST', body: { amount } }),
    deleteGoal: (id) => request(`./api/goals/${id}`, { method: 'DELETE' }),
    createRule: (body) => request('./api/rules', { method: 'POST', body }),
    deleteRule: (id) => request(`./api/rules/${id}`, { method: 'DELETE' }),
    runWhatIf: (items) => request('./api/forecast/what-if', { method: 'POST', body: { items } }),
    restoreBackup: (backup) => request('./api/import/restore', { method: 'POST', body: { backup } }),
    loadDemo: () => request('./api/demo', { method: 'POST', body: {} }),
    resetAll: () => request('./api/reset', { method: 'POST', body: {} })
  };

  global.CadenceClient = {
    api,
    parseMoneyInputToCents,
    formatCents,
    centsToDecimalString,
    occurrencesPerYear,
    toPerPaycheckCents,
    formatShortDate
  };
})(window);
