(function (global) {
  'use strict';

  const {
    api,
    parseMoneyInputToCents,
    formatCents,
    centsToDecimalString,
    occurrencesPerYear,
    toPerPaycheckCents,
    formatShortDate
  } = global.CadenceClient;

  const { renderRunwayChart } = global.CadenceCharts;

  const CATEGORIES = [
    'Housing',
    'Utilities',
    'Groceries',
    'Dining',
    'Transport',
    'Subscriptions',
    'Health',
    'Shopping',
    'Debt',
    'Personal',
    'Income',
    'General',
    'Other'
  ];

  const FREQUENCY_OPTIONS = [
    { value: 'daily', label: 'Daily' },
    { value: 'weekly', label: 'Weekly' },
    { value: 'biweekly', label: 'Every 2 Weeks (Bi-weekly)' },
    { value: 'semimonthly', label: 'Twice a Month (Semi-monthly)' },
    { value: 'monthly', label: 'Monthly' },
    { value: 'quarterly', label: 'Quarterly (Every 3 Months)' },
    { value: 'semiannual', label: 'Every 6 Months' },
    { value: 'annual', label: 'Yearly (Annual)' },
    { value: 'custom', label: 'Custom Interval...' }
  ];

  const PAY_FREQUENCIES = [
    { value: 'weekly', title: 'Weekly', sub: '52 paychecks / year' },
    { value: 'biweekly', title: 'Every 2 Weeks', sub: '26 paychecks / year' },
    { value: 'semimonthly', title: 'Twice a Month', sub: '24 paychecks / year' },
    { value: 'monthly', title: 'Monthly', sub: '12 paychecks / year' },
    { value: 'quarterly', title: 'Quarterly', sub: '4 payouts / year' },
    { value: 'annual', title: 'Yearly', sub: '1 payout / year' }
  ];

  const STARTER_CHIPS = [
    { label: 'Rent / Mortgage', name: 'Apartment Rent', amount: '1450.00', cost_type: 'recurring', frequency: 'monthly', category: 'Housing', is_essential: true },
    { label: 'Groceries', name: 'Weekly Groceries', amount: '135.00', cost_type: 'recurring', frequency: 'weekly', category: 'Groceries', is_essential: true },
    { label: 'Electric & Utilities', name: 'Electric & Gas Utility', amount: '115.00', cost_type: 'recurring', frequency: 'monthly', category: 'Utilities', is_essential: true },
    { label: 'Internet & Phone', name: 'Internet & Mobile', amount: '105.00', cost_type: 'recurring', frequency: 'monthly', category: 'Utilities', is_essential: true },
    { label: 'Streaming Subscription', name: 'Streaming Bundle', amount: '17.99', cost_type: 'recurring', frequency: 'monthly', category: 'Subscriptions', is_essential: false },
    { label: 'One-Time Purchase', name: 'Car Brake Service', amount: '320.00', cost_type: 'once', frequency: 'once', category: 'Transport', is_essential: true }
  ];

  const ICONS = {
    overview: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
    pay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/></svg>',
    costs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/></svg>',
    import: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v12m0 0-4-4m4 4 4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
    whatif: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 3v18h18"/><path d="m7 14 4-4 4 3 5-6"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>',
    logo: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4 17l5-5 4 4 7-9"/><path d="M16 7h4v4"/></svg>'
  };

  const appState = {
    serverState: null,
    activeView: 'overview',
    wizardForced: false,
    wizardStep: 1,
    step1Draft: {
      name: 'Primary Paycheck',
      frequency: 'biweekly',
      amount: '',
      anchor_date: '',
      starting_balance: '1850.00'
    },
    step2Draft: {
      cost_type: 'recurring',
      name: '',
      amount: '',
      category: 'Housing',
      is_essential: true,
      frequency: 'monthly',
      interval_count: 1,
      interval_unit: 'months',
      due_date: '',
      end_date: ''
    },
    costFilter: 'all',
    costSearch: '',
    txSearch: '',
    txCategory: 'all',
    importRaw: { filename: '', content: '' },
    importPreview: null,
    showPasteCsv: false,
    whatIfItems: [],
    whatIfComparison: null
  };

  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function nextFridayFrom(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = dt.getUTCDay();
    let delta = (5 - dow + 7) % 7;
    if (delta === 0) delta = 7;
    dt.setUTCDate(dt.getUTCDate() + delta);
    return dt.toISOString().slice(0, 10);
  }

  function getCurrency() {
    return appState.serverState?.settings?.currency || 'USD';
  }

  function fmt(cents, opts = {}) {
    return formatCents(cents, { currency: getCurrency(), ...opts });
  }

  function showToast(message, isError = false) {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const el = document.createElement('div');
    el.className = `toast ${isError ? 'is-error' : ''}`;
    el.innerHTML = `<span>${escapeHtml(message)}</span>`;
    region.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3600);
  }

  function applyTheme(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    try {
      localStorage.setItem('cadence_theme', t);
    } catch {
      // ignore
    }
  }

  async function toggleTheme() {
    const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const next = cur === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try {
      const res = await api.updateSettings({ theme: next });
      appState.serverState = res.state;
      render();
    } catch {
      render();
    }
  }

  function openModal(title, bodyHtml, onMount) {
    const backdrop = document.getElementById('modal-backdrop');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    titleEl.textContent = title;
    bodyEl.innerHTML = bodyHtml;
    backdrop.hidden = false;
    if (onMount) onMount(bodyEl);
  }

  function closeModal() {
    const backdrop = document.getElementById('modal-backdrop');
    backdrop.hidden = true;
    document.getElementById('modal-body').innerHTML = '';
  }

  function showConfirmModal({ title, message, confirmLabel = 'Confirm', danger = false, onConfirm }) {
    openModal(
      title,
      `<p style="margin:0 0 12px;color:var(--text-secondary);">${escapeHtml(message)}</p>
       <div class="modal-footer">
         <button type="button" class="btn" id="btn-confirm-cancel">Cancel</button>
         <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="btn-confirm-ok">${escapeHtml(confirmLabel)}</button>
       </div>`,
      (root) => {
        root.querySelector('#btn-confirm-cancel').onclick = closeModal;
        root.querySelector('#btn-confirm-ok').onclick = async () => {
          closeModal();
          await onConfirm();
        };
      }
    );
  }

  function syncDraftsFromState() {
    const st = appState.serverState;
    if (!st) return;
    const primary = st.incomes.find((i) => i.is_primary === 1) || st.incomes[0];
    if (primary) {
      appState.step1Draft = {
        name: primary.name,
        frequency: primary.frequency,
        amount: centsToDecimalString(primary.amount_cents),
        anchor_date: primary.anchor_date,
        starting_balance: centsToDecimalString(
          Number.parseInt(st.settings.starting_balance_cents || '0', 10) || 0
        )
      };
    } else {
      appState.step1Draft.anchor_date = appState.step1Draft.anchor_date || nextFridayFrom(st.today);
      appState.step1Draft.starting_balance = centsToDecimalString(
        Number.parseInt(st.settings.starting_balance_cents || '185000', 10) || 0
      );
    }
    if (!appState.step2Draft.due_date) {
      appState.step2Draft.due_date = st.today;
    }
  }

  function isOnboardingActive() {
    const st = appState.serverState;
    if (!st) return false;
    return appState.wizardForced || st.settings.onboarding_completed !== '1';
  }

  // =========================================================
  // ONBOARDING RENDERING
  // =========================================================
  function renderOnboarding() {
    const st = appState.serverState;
    const step = appState.wizardStep;
    const themeLabel = document.documentElement.getAttribute('data-theme') === 'dark' ? 'Light Mode' : 'Dark Mode';

    const root = document.getElementById('app-root');
    root.innerHTML = `
      <div class="onboarding-shell">
        <header class="onboarding-topbar">
          <div class="brand-mark">
            <span class="brand-emblem">${ICONS.logo}</span>
            <span>Cadence Finance</span>
          </div>

          <nav class="step-indicator" aria-label="Setup steps">
            <span class="step-item ${step === 1 ? 'is-active' : 'is-done'}">
              <span class="step-num">${step === 1 ? '1' : '✓'}</span>
              <span>Your Pay</span>
            </span>
            <span class="step-sep"></span>
            <span class="step-item ${step === 2 ? 'is-active' : ''}">
              <span class="step-num">2</span>
              <span>Your Costs</span>
            </span>
          </nav>

          <div style="display:flex;align-items:center;gap:8px;">
            <button type="button" class="btn btn-sm" id="btn-theme-toggle">${themeLabel}</button>
            <button type="button" class="btn btn-sm" id="btn-onboarding-demo">Explore with Sample Data</button>
          </div>
        </header>

        <main class="onboarding-container">
          ${step === 1 ? renderOnboardingStep1HTML(st) : renderOnboardingStep2HTML(st)}
        </main>
      </div>
    `;

    document.getElementById('btn-theme-toggle').onclick = toggleTheme;
    document.getElementById('btn-onboarding-demo').onclick = async () => {
      try {
        const res = await api.loadDemo();
        appState.serverState = res.state;
        appState.wizardForced = false;
        appState.activeView = 'overview';
        syncDraftsFromState();
        render();
        showToast('Sample workspace loaded into local SQLite.');
      } catch (err) {
        showToast(err.message, true);
      }
    };

    if (step === 1) bindOnboardingStep1(st);
    else bindOnboardingStep2(st);
  }

  function renderOnboardingStep1HTML(st) {
    const d = appState.step1Draft;
    return `
      <div class="onboarding-header">
        <h1>How frequently are you paid, and how much?</h1>
        <p>Start with your net take-home paycheck. Cadence balances every recurring and one-time cost around your pay cycle.</p>
      </div>

      <form id="form-onboarding-pay" class="panel" style="display:flex;flex-direction:column;gap:20px;">
        <div>
          <label style="display:block;font-size:12.5px;font-weight:600;color:var(--text-secondary);margin-bottom:8px;">Paycheck Frequency</label>
          <div class="freq-grid" role="radiogroup" aria-label="Paycheck frequency">
            ${PAY_FREQUENCIES.map(
              (f) => `
                <button type="button"
                  id="pay-freq-${f.value}"
                  class="freq-card ${d.frequency === f.value ? 'is-selected' : ''}"
                  data-pay-freq="${f.value}"
                  aria-pressed="${d.frequency === f.value ? 'true' : 'false'}">
                  <span class="freq-card-title">${f.title}</span>
                  <span class="freq-card-sub">${f.sub}</span>
                </button>`
            ).join('')}
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="input-pay-amount">Take-Home Paycheck Amount</label>
            <div class="input-money-wrap">
              <span class="input-money-prefix">$</span>
              <input id="input-pay-amount" class="input num" type="text" inputmode="decimal" placeholder="2450.00" value="${escapeHtml(d.amount)}" required />
            </div>
            <span class="field-hint">Net deposit amount that lands in your account.</span>
          </div>

          <div class="field">
            <label for="input-pay-date">Next Payday Date</label>
            <input id="input-pay-date" class="input" type="date" value="${escapeHtml(d.anchor_date || nextFridayFrom(st.today))}" required />
            <span class="field-hint">Anchors your pay periods and 90-day cashflow peaks.</span>
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="input-starting-balance">Current Checking Balance</label>
            <div class="input-money-wrap">
              <span class="input-money-prefix">$</span>
              <input id="input-starting-balance" class="input num" type="text" inputmode="decimal" placeholder="1850.00" value="${escapeHtml(d.starting_balance)}" />
            </div>
            <span class="field-hint">Starting point for your 90-day daily balance forecast.</span>
          </div>

          <div class="field">
            <label for="input-pay-name">Paycheck Label (Optional)</label>
            <input id="input-pay-name" class="input" type="text" value="${escapeHtml(d.name)}" placeholder="Primary Paycheck" />
          </div>
        </div>

        <div class="calc-banner" id="pay-calc-banner"></div>

        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="submit" class="btn btn-primary btn-lg" id="btn-save-pay-next">Save Pay &amp; Add Costs →</button>
        </div>
      </form>
    `;
  }

  function updatePayCalcBanner() {
    const banner = document.getElementById('pay-calc-banner');
    if (!banner) return;
    const cents = parseMoneyInputToCents(appState.step1Draft.amount) || 0;
    const perYr = occurrencesPerYear(appState.step1Draft.frequency);
    const annualCents = Math.round(cents * perYr);
    const monthlyCents = Math.round(annualCents / 12);
    banner.innerHTML = `
      <div class="calc-stat">
        <span class="calc-stat-label">Paychecks / Year</span>
        <span class="calc-stat-val num">${perYr}×</span>
      </div>
      <div class="calc-stat">
        <span class="calc-stat-label">Normalized Monthly Income</span>
        <span class="calc-stat-val num">${fmt(monthlyCents)}</span>
      </div>
      <div class="calc-stat">
        <span class="calc-stat-label">Annual Take-Home</span>
        <span class="calc-stat-val num" style="color:var(--accent);">${fmt(annualCents)}</span>
      </div>
    `;
  }

  function bindOnboardingStep1() {
    updatePayCalcBanner();

    document.querySelectorAll('[data-pay-freq]').forEach((btn) => {
      btn.onclick = () => {
        appState.step1Draft.frequency = btn.dataset.payFreq;
        document.querySelectorAll('[data-pay-freq]').forEach((b) => {
          const active = b.dataset.payFreq === appState.step1Draft.frequency;
          b.classList.toggle('is-selected', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        updatePayCalcBanner();
      };
    });

    const amtEl = document.getElementById('input-pay-amount');
    amtEl.oninput = () => {
      appState.step1Draft.amount = amtEl.value;
      updatePayCalcBanner();
    };
    const dateEl = document.getElementById('input-pay-date');
    dateEl.oninput = () => {
      appState.step1Draft.anchor_date = dateEl.value;
    };
    const balEl = document.getElementById('input-starting-balance');
    balEl.oninput = () => {
      appState.step1Draft.starting_balance = balEl.value;
    };
    const nameEl = document.getElementById('input-pay-name');
    nameEl.oninput = () => {
      appState.step1Draft.name = nameEl.value;
    };

    document.getElementById('form-onboarding-pay').onsubmit = async (e) => {
      e.preventDefault();
      const amountCents = parseMoneyInputToCents(appState.step1Draft.amount);
      if (!amountCents || amountCents <= 0) {
        showToast('Enter a valid paycheck amount greater than $0.00.', true);
        amtEl.focus();
        return;
      }
      const startBalCents = parseMoneyInputToCents(appState.step1Draft.starting_balance);
      try {
        const res = await api.savePaySetup({
          name: appState.step1Draft.name || 'Primary Paycheck',
          amount_cents: amountCents,
          frequency: appState.step1Draft.frequency,
          anchor_date: appState.step1Draft.anchor_date,
          starting_balance_cents: startBalCents !== null ? startBalCents : 0,
          completeOnboarding: false
        });
        appState.serverState = res.state;
        appState.wizardStep = 2;
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    };
  }

  function renderOnboardingStep2HTML(st) {
    const snap = st.snapshot;
    const bal = snap.balancing;
    const d = appState.step2Draft;
    const isRecurring = d.cost_type === 'recurring';
    const costs = snap.enrichedCosts || [];

    return `
      <div class="onboarding-header">
        <h1>Add your recurring bills &amp; one-time costs</h1>
        <p>Choose whether each expense happens once or repeats on any schedule—Cadence automatically sets aside the exact share from each paycheck.</p>
      </div>

      <div class="balance-meter" id="onboard-balance-meter">
        <div class="equation-row">
          <div class="eq-pill">
            <small>${escapeHtml(snap.paySummary.frequencyLabel)} Paycheck</small>
            <strong class="num">${fmt(bal.paycheckCents)}</strong>
          </div>
          <span class="eq-op">−</span>
          <div class="eq-pill">
            <small>Recurring / Paycheck</small>
            <strong class="num">${fmt(bal.recurringReservePerPaycheckCents)}</strong>
          </div>
          <span class="eq-op">−</span>
          <div class="eq-pill">
            <small>One-Time This Period</small>
            <strong class="num">${fmt(bal.oneTimeThisPeriodCents)}</strong>
          </div>
          <span class="eq-op">=</span>
          <div class="eq-pill" style="background:var(--accent-soft);">
            <small>Safe to Spend / Paycheck</small>
            <strong class="num" style="color:${bal.safeToSpendPerPaycheckCents < 0 ? 'var(--danger)' : 'var(--accent)'};">
              ${fmt(bal.safeToSpendPerPaycheckCents)}
            </strong>
          </div>
        </div>
      </div>

      <div class="panel" style="margin-bottom:18px;">
        <div class="panel-header" style="margin-bottom:10px;">
          <div>
            <h2 class="panel-title">Add a Cost</h2>
            <p class="panel-desc">Click a quick starter chip or enter your own expense below.</p>
          </div>
          <div class="segmented" role="group" aria-label="Cost type">
            <button type="button" id="cost-type-once" class="segmented-btn ${!isRecurring ? 'is-selected' : ''}">One-Time</button>
            <button type="button" id="cost-type-recurring" class="segmented-btn ${isRecurring ? 'is-selected' : ''}">Recurring</button>
          </div>
        </div>

        <div class="chip-row">
          ${STARTER_CHIPS.map(
            (chip, idx) => `<button type="button" class="chip-btn" data-starter-chip="${idx}">${escapeHtml(chip.label)}</button>`
          ).join('')}
          <button type="button" class="chip-btn" id="btn-onboard-debt-plan" style="border-color:var(--accent);color:var(--accent);">+ Debt Payoff Plan</button>
        </div>

        <form id="form-onboard-cost" style="display:flex;flex-direction:column;gap:14px;">
          <div class="form-grid-3">
            <div class="field">
              <label for="onboard-cost-name">Cost Name</label>
              <input id="onboard-cost-name" class="input" type="text" placeholder="e.g. Apartment Rent or Brake Pads" value="${escapeHtml(d.name)}" required />
            </div>

            <div class="field">
              <label for="onboard-cost-amount">Amount</label>
              <div class="input-money-wrap">
                <span class="input-money-prefix">$</span>
                <input id="onboard-cost-amount" class="input num" type="text" inputmode="decimal" placeholder="1450.00" value="${escapeHtml(d.amount)}" required />
              </div>
            </div>

            <div class="field">
              <label for="onboard-cost-category">Category</label>
              <select id="onboard-cost-category" class="select">
                ${CATEGORIES.filter((c) => c !== 'Income')
                  .map((c) => `<option value="${c}" ${d.category === c ? 'selected' : ''}>${c}</option>`)
                  .join('')}
              </select>
            </div>
          </div>

          <div class="form-grid-3">
            <div class="field">
              <label for="onboard-cost-date">${isRecurring ? 'Next Due Date' : 'Expense / Due Date'}</label>
              <input id="onboard-cost-date" class="input" type="date" value="${escapeHtml(d.due_date || st.today)}" required />
            </div>

            ${
              isRecurring
                ? `<div class="field">
                     <label for="onboard-cost-frequency">Frequency</label>
                     <select id="onboard-cost-frequency" class="select">
                       ${FREQUENCY_OPTIONS.map(
                         (opt) => `<option value="${opt.value}" ${d.frequency === opt.value ? 'selected' : ''}>${opt.label}</option>`
                       ).join('')}
                     </select>
                   </div>`
                : `<div class="field">
                     <label>Schedule</label>
                     <div class="input" style="background:var(--surface-subtle);color:var(--text-secondary);">Single One-Time Expense</div>
                   </div>`
            }

            <div class="field">
              <label for="onboard-cost-essential">Priority</label>
              <select id="onboard-cost-essential" class="select">
                <option value="1" ${d.is_essential ? 'selected' : ''}>Essential (Need)</option>
                <option value="0" ${!d.is_essential ? 'selected' : ''}>Flexible (Want)</option>
              </select>
            </div>
          </div>

          ${
            isRecurring && d.frequency === 'custom'
              ? `<div class="form-grid-3">
                   <div class="field">
                     <label for="onboard-cost-interval-count">Repeat Every</label>
                     <input id="onboard-cost-interval-count" class="input num" type="number" min="1" max="365" value="${d.interval_count}" />
                   </div>
                   <div class="field">
                     <label for="onboard-cost-interval-unit">Unit</label>
                     <select id="onboard-cost-interval-unit" class="select">
                       <option value="days" ${d.interval_unit === 'days' ? 'selected' : ''}>Days</option>
                       <option value="weeks" ${d.interval_unit === 'weeks' ? 'selected' : ''}>Weeks</option>
                       <option value="months" ${d.interval_unit === 'months' ? 'selected' : ''}>Months</option>
                     </select>
                   </div>
                   <div class="field">
                     <label for="onboard-cost-end-date">End Date (Optional)</label>
                     <input id="onboard-cost-end-date" class="input" type="date" value="${escapeHtml(d.end_date)}" />
                   </div>
                 </div>`
              : ''
          }

          <div class="toolbar-row" style="padding-top:4px;">
            <span id="onboard-cost-per-paycheck-preview" style="font-size:13px;color:var(--text-secondary);font-weight:500;"></span>
            <button type="submit" class="btn btn-primary" id="btn-onboard-add-cost">+ Add Cost</button>
          </div>
        </form>
      </div>

      <div class="panel" style="margin-bottom:20px;">
        <div class="panel-header" style="margin-bottom:8px;">
          <h2 class="panel-title">Added Costs (${costs.length})</h2>
          <button type="button" class="btn btn-sm" id="btn-onboard-open-import">Import Bank CSV / OFX...</button>
        </div>
        <div id="onboard-costs-list">
          ${
            costs.length === 0
              ? `<div class="empty-state">No costs added yet. Add recurring bills or one-time expenses above, or import a bank statement.</div>`
              : `<div class="table-wrap">
                   <table class="data-table">
                     <thead>
                       <tr>
                         <th>Name</th>
                         <th>Type / Frequency</th>
                         <th>Due Date</th>
                         <th class="text-right">Amount</th>
                         <th class="text-right">Per Paycheck</th>
                         <th class="text-right">Action</th>
                       </tr>
                     </thead>
                     <tbody>
                       ${costs
                         .map(
                           (c) => `
                             <tr>
                               <td><strong>${escapeHtml(c.name)}</strong> <span class="badge">${escapeHtml(c.category)}</span></td>
                               <td><span class="badge ${c.cost_type === 'once' ? 'badge-info' : 'badge-accent'}">${escapeHtml(c.frequencyLabel)}</span></td>
                               <td class="num">${escapeHtml(formatShortDate(c.due_date))}</td>
                               <td class="text-right num">${fmt(c.amount_cents)}</td>
                               <td class="text-right num">${c.cost_type === 'once' ? 'This period' : fmt(c.perPaycheckCents)}</td>
                               <td class="text-right">
                                 <button type="button" class="btn btn-ghost btn-sm" data-onboard-del-cost="${c.id}">Remove</button>
                               </td>
                             </tr>`
                         )
                         .join('')}
                     </tbody>
                   </table>
                 </div>`
          }
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <button type="button" class="btn" id="btn-back-to-pay">← Edit Paycheck</button>
        <button type="button" class="btn btn-primary btn-lg" id="btn-finish-onboarding">Open My Finance Workspace →</button>
      </div>
    `;
  }

  function updateOnboardPerPaycheckPreview(st) {
    const el = document.getElementById('onboard-cost-per-paycheck-preview');
    if (!el) return;
    const d = appState.step2Draft;
    const cents = parseMoneyInputToCents(d.amount) || 0;
    if (cents <= 0) {
      el.textContent = d.cost_type === 'once'
        ? 'One-time expense deducted on its due date.'
        : 'Enter an amount to see how much each paycheck reserves.';
      return;
    }
    if (d.cost_type === 'once') {
      el.textContent = `One-time expense of ${fmt(cents)} scheduled for ${formatShortDate(d.due_date || st.today)}.`;
      return;
    }
    const pay = st.snapshot.paySummary;
    const primary = st.incomes.find((i) => i.is_primary === 1) || st.incomes[0];
    const perPay = toPerPaycheckCents(
      cents,
      d.frequency,
      d.interval_count,
      d.interval_unit,
      pay.frequency,
      primary?.interval_count || 1,
      primary?.interval_unit || 'months'
    );
    el.innerHTML = `Sets aside <strong class="num" style="color:var(--accent);">${fmt(perPay)}</strong> from each ${escapeHtml(pay.frequencyLabel.toLowerCase())} paycheck.`;
  }

  function bindOnboardingStep2(st) {
    updateOnboardPerPaycheckPreview(st);

    document.getElementById('cost-type-once').onclick = () => {
      appState.step2Draft.cost_type = 'once';
      appState.step2Draft.frequency = 'once';
      render();
    };
    document.getElementById('cost-type-recurring').onclick = () => {
      appState.step2Draft.cost_type = 'recurring';
      if (appState.step2Draft.frequency === 'once') {
        appState.step2Draft.frequency = 'monthly';
      }
      render();
    };

    document.querySelectorAll('[data-starter-chip]').forEach((btn) => {
      btn.onclick = () => {
        const chip = STARTER_CHIPS[Number(btn.dataset.starterChip)];
        if (!chip) return;
        appState.step2Draft = {
          ...appState.step2Draft,
          name: chip.name,
          amount: chip.amount,
          cost_type: chip.cost_type,
          frequency: chip.frequency,
          category: chip.category,
          is_essential: chip.is_essential
        };
        render();
      };
    });

    const debtChipBtn = document.getElementById('btn-onboard-debt-plan');
    if (debtChipBtn) {
      debtChipBtn.onclick = () => openCostModal(null, { initialType: 'debt' });
    }

    const nameEl = document.getElementById('onboard-cost-name');
    const amtEl = document.getElementById('onboard-cost-amount');
    const catEl = document.getElementById('onboard-cost-category');
    const dateEl = document.getElementById('onboard-cost-date');
    const essEl = document.getElementById('onboard-cost-essential');
    const freqEl = document.getElementById('onboard-cost-frequency');
    const countEl = document.getElementById('onboard-cost-interval-count');
    const unitEl = document.getElementById('onboard-cost-interval-unit');
    const endEl = document.getElementById('onboard-cost-end-date');

    nameEl.oninput = () => (appState.step2Draft.name = nameEl.value);
    amtEl.oninput = () => {
      appState.step2Draft.amount = amtEl.value;
      updateOnboardPerPaycheckPreview(st);
    };
    catEl.onchange = () => (appState.step2Draft.category = catEl.value);
    dateEl.oninput = () => {
      appState.step2Draft.due_date = dateEl.value;
      updateOnboardPerPaycheckPreview(st);
    };
    essEl.onchange = () => (appState.step2Draft.is_essential = essEl.value === '1');
    if (freqEl) {
      freqEl.onchange = () => {
        appState.step2Draft.frequency = freqEl.value;
        if (freqEl.value === 'custom') {
          render();
        } else {
          updateOnboardPerPaycheckPreview(st);
        }
      };
    }
    if (countEl) {
      countEl.oninput = () => {
        appState.step2Draft.interval_count = Math.max(1, Number(countEl.value) || 1);
        updateOnboardPerPaycheckPreview(st);
      };
    }
    if (unitEl) {
      unitEl.onchange = () => {
        appState.step2Draft.interval_unit = unitEl.value;
        updateOnboardPerPaycheckPreview(st);
      };
    }
    if (endEl) {
      endEl.oninput = () => (appState.step2Draft.end_date = endEl.value);
    }

    document.getElementById('form-onboard-cost').onsubmit = async (e) => {
      e.preventDefault();
      const d = appState.step2Draft;
      const amountCents = parseMoneyInputToCents(d.amount);
      if (!amountCents || amountCents <= 0) {
        showToast('Enter a valid cost amount greater than $0.00.', true);
        amtEl.focus();
        return;
      }
      try {
        const res = await api.createCost({
          name: d.name,
          amount_cents: amountCents,
          cost_type: d.cost_type,
          frequency: d.cost_type === 'once' ? 'once' : d.frequency,
          interval_count: d.interval_count,
          interval_unit: d.interval_unit,
          due_date: d.due_date || st.today,
          end_date: d.end_date || null,
          category: d.category,
          is_essential: d.is_essential ? 1 : 0
        });
        appState.serverState = res.state;
        appState.step2Draft.name = '';
        appState.step2Draft.amount = '';
        appState.step2Draft.end_date = '';
        render();
        showToast(`Added "${res.cost.name}".`);
      } catch (err) {
        showToast(err.message, true);
      }
    };

    document.querySelectorAll('[data-onboard-del-cost]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const res = await api.deleteCost(btn.dataset.onboardDelCost);
          appState.serverState = res.state;
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });

    document.getElementById('btn-back-to-pay').onclick = () => {
      appState.wizardStep = 1;
      render();
    };

    document.getElementById('btn-onboard-open-import').onclick = async () => {
      try {
        const res = await api.completeOnboarding();
        appState.serverState = res.state;
        appState.wizardForced = false;
        appState.activeView = 'import';
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    };

    document.getElementById('btn-finish-onboarding').onclick = async () => {
      try {
        const res = await api.completeOnboarding();
        appState.serverState = res.state;
        appState.wizardForced = false;
        appState.activeView = 'overview';
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    };
  }

  // =========================================================
  // MAIN WORKSPACE SHELL
  // =========================================================
  const VIEW_META = {
    overview: { title: 'Overview', subtitle: 'Paycheck balance, 90-day daily cashflow runway, and upcoming bills' },
    pay: { title: 'Pay & Income', subtitle: 'Configure paycheck frequency, starting balance, and extra income streams' },
    costs: { title: 'Costs & Bills', subtitle: 'Manage one-time expenses and recurring costs across any schedule' },
    import: { title: 'Transactions & Import', subtitle: 'Import CSV, OFX, QFX, or JSON bank files and auto-detect recurring bills' },
    whatif: { title: 'Goals & What-If', subtitle: 'Plan sinking-fund buckets and test future affordability before committing' },
    settings: { title: 'Data & Settings', subtitle: 'Local SQLite database status, safety buffer, backups, and setup wizard' }
  };

  function renderWorkspace() {
    const st = appState.serverState;
    const snap = st.snapshot;
    const view = appState.activeView;
    const meta = VIEW_META[view] || VIEW_META.overview;
    const themeLabel = document.documentElement.getAttribute('data-theme') === 'dark' ? 'Light Theme' : 'Dark Theme';

    const navItems = [
      { id: 'overview', label: 'Overview', icon: ICONS.overview },
      { id: 'pay', label: 'Pay & Income', icon: ICONS.pay },
      { id: 'costs', label: 'Costs & Bills', icon: ICONS.costs },
      { id: 'import', label: 'Transactions & Import', icon: ICONS.import },
      { id: 'whatif', label: 'Goals & What-If', icon: ICONS.whatif },
      { id: 'settings', label: 'Data & Settings', icon: ICONS.settings }
    ];

    const root = document.getElementById('app-root');
    root.innerHTML = `
      <div class="workspace-shell">
        <aside class="sidebar">
          <div class="sidebar-brand">
            <div class="brand-mark">
              <span class="brand-emblem">${ICONS.logo}</span>
              <span>Cadence Finance</span>
            </div>
          </div>

          <button type="button" class="sidebar-pay-pill" id="sidebar-pay-pill" title="Edit paycheck schedule">
            <div class="sidebar-pay-label">Active Paycheck</div>
            <div class="sidebar-pay-value num">${fmt(snap.paySummary.amountCents)}</div>
            <div class="sidebar-pay-sub">${escapeHtml(snap.paySummary.frequencyLabel)} · Next ${escapeHtml(formatShortDate(snap.payPeriod.nextPaydayISO))}</div>
          </button>

          <nav class="sidebar-nav" aria-label="Workspace sections">
            ${navItems
              .map(
                (item) => `
                  <button type="button"
                    id="nav-${item.id}"
                    class="nav-item ${view === item.id ? 'is-active' : ''}"
                    data-nav-view="${item.id}">
                    ${item.icon}
                    <span>${item.label}</span>
                  </button>`
              )
              .join('')}
          </nav>

          <div class="sidebar-footer">
            <button type="button" class="btn btn-sm" id="btn-theme-toggle" style="width:100%;">${themeLabel}</button>
            <div class="storage-badge">
              <span class="storage-dot"></span>
              <span>Local SQLite · Offline</span>
            </div>
          </div>
        </aside>

        <div class="main-column">
          <header class="workspace-topbar">
            <div class="workspace-heading-wrap">
              <h1 id="view-title">${meta.title}</h1>
              <span class="workspace-subtitle">${meta.subtitle}</span>
            </div>
            <div class="topbar-actions">
              <button type="button" class="btn btn-sm" id="btn-cmd-palette" title="Quick Jump (Ctrl/Cmd + K)">Quick Jump ⌘K</button>
              <button type="button" class="btn btn-primary btn-sm" id="btn-topbar-add-cost">+ Add Cost</button>
            </div>
          </header>

          <main class="workspace-content" id="workspace-main"></main>
        </div>
      </div>
    `;

    document.getElementById('sidebar-pay-pill').onclick = () => {
      appState.activeView = 'pay';
      render();
    };
    document.querySelectorAll('[data-nav-view]').forEach((btn) => {
      btn.onclick = () => {
        appState.activeView = btn.dataset.navView;
        render();
      };
    });
    document.getElementById('btn-theme-toggle').onclick = toggleTheme;
    document.getElementById('btn-cmd-palette').onclick = openCommandPalette;
    document.getElementById('btn-topbar-add-cost').onclick = () => openCostModal(null);

    const container = document.getElementById('workspace-main');
    if (view === 'overview') renderOverviewView(container, st);
    else if (view === 'pay') renderPayView(container, st);
    else if (view === 'costs') renderCostsView(container, st);
    else if (view === 'import') renderImportView(container, st);
    else if (view === 'whatif') renderWhatIfView(container, st);
    else renderSettingsView(container, st);
  }

  // =========================================================
  // VIEW 1: OVERVIEW
  // =========================================================
  function renderOverviewView(container, st) {
    const snap = st.snapshot;
    const bal = snap.balancing;
    const rw = snap.runwaySummary;
    const h = snap.health503020;

    const safeClass =
      bal.safeToSpendPerPaycheckCents < 0
        ? 'is-negative'
        : bal.safeToSpendPerPaycheckCents < 15000
          ? 'is-warning'
          : 'is-positive';

    const lowAlert = rw.firstNegativeDate
      ? `<span class="badge badge-danger">Overdraft projected ${escapeHtml(formatShortDate(rw.firstNegativeDate))}</span>`
      : rw.firstBelowBufferDate
        ? `<span class="badge badge-warning">Dips below ${fmt(bal.safetyBufferCents)} on ${escapeHtml(formatShortDate(rw.firstBelowBufferDate))}</span>`
        : `<span class="badge badge-accent">Low point: ${fmt(rw.lowestBalanceCents)} (${escapeHtml(formatShortDate(rw.lowestBalanceDate))})</span>`;

    container.innerHTML = `
      <section class="kpi-strip" aria-label="Paycheck balance overview">
        <div class="kpi-cell">
          <span class="kpi-label">Safe to Spend This Paycheck</span>
          <span class="kpi-value num ${safeClass}">${fmt(bal.safeToSpendPerPaycheckCents)}</span>
          <span class="kpi-sub num">${fmt(bal.dailySafeToSpendCents)}/day · ${snap.payPeriod.daysRemaining}d to payday</span>
        </div>
        <div class="kpi-cell">
          <span class="kpi-label">Bill Reserve / Paycheck</span>
          <span class="kpi-value num">${fmt(bal.recurringReservePerPaycheckCents + bal.oneTimeThisPeriodCents)}</span>
          <span class="kpi-sub num">${fmt(bal.recurringReservePerPaycheckCents)} recurring · ${fmt(bal.oneTimeThisPeriodCents)} one-time</span>
        </div>
        <div class="kpi-cell">
          <span class="kpi-label">90-Day Projected Balance</span>
          <span class="kpi-value num">${fmt(rw.endingBalance90dCents)}</span>
          <span class="kpi-sub">${lowAlert}</span>
        </div>
        <div class="kpi-cell">
          <span class="kpi-label">Monthly Surplus Rate</span>
          <span class="kpi-value num ${h.savingsPct < 0 ? 'is-negative' : ''}">${h.savingsPct}%</span>
          <span class="kpi-sub num">${fmt(h.monthlySurplusCents)} / mo after recurring bills</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">90-Day Daily Cashflow Runway</h2>
            <p class="panel-desc">Starting from ${fmt(rw.startingBalanceCents)} today. Hover any day to inspect scheduled paydays and bills.</p>
          </div>
          <div style="display:flex;gap:12px;align-items:center;font-size:12px;color:var(--text-secondary);">
            <span><span style="display:inline-block;width:10px;height:3px;background:var(--chart-baseline);vertical-align:middle;margin-right:4px;"></span>Balance</span>
            <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--chart-baseline);vertical-align:middle;margin-right:4px;"></span>Payday</span>
            <span><span style="display:inline-block;width:12px;border-top:2px dashed var(--chart-buffer);vertical-align:middle;margin-right:4px;"></span>Buffer</span>
          </div>
        </div>
        <div class="chart-container">
          <canvas id="overview-runway-canvas"></canvas>
          <div id="overview-runway-tooltip" class="chart-tooltip" hidden></div>
        </div>
      </section>

      <div class="grid-2-asymmetric">
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">Upcoming Bills &amp; Paydays (45 Days)</h2>
              <p class="panel-desc">Click Mark Paid when a bill clears to log it and advance its next due date.</p>
            </div>
            <button type="button" class="btn btn-sm" id="btn-overview-manage-costs">Manage Costs</button>
          </div>
          ${
            snap.upcomingEvents.length === 0
              ? `<div class="empty-state">No scheduled bills or paydays in the next 45 days.</div>`
              : `<div class="table-wrap">
                   <table class="data-table">
                     <thead>
                       <tr>
                         <th>Date</th>
                         <th>Item</th>
                         <th class="text-right">Amount</th>
                         <th class="text-right">Action</th>
                       </tr>
                     </thead>
                     <tbody>
                       ${snap.upcomingEvents
                         .slice(0, 14)
                         .map(
                           (ev) => `
                             <tr>
                               <td class="num" style="white-space:nowrap;">${escapeHtml(formatShortDate(ev.date))} <span style="color:var(--text-muted);font-size:11.5px;">(${ev.daysAway === 0 ? 'Today' : `${ev.daysAway}d`})</span></td>
                               <td>
                                 <strong>${escapeHtml(ev.name)}</strong>
                                 ${
                                   ev.type === 'income'
                                     ? `<span class="badge badge-accent">Payday</span>`
                                     : `<span class="badge ${ev.costType === 'once' ? 'badge-info' : ''}">${escapeHtml(ev.category || 'Bill')}</span>`
                                 }
                               </td>
                               <td class="text-right num" style="color:${ev.type === 'income' ? 'var(--accent)' : 'var(--text-primary)'};font-weight:600;">
                                 ${ev.type === 'income' ? '+' : '-'}${fmt(ev.amountCents)}
                               </td>
                               <td class="text-right">
                                 ${
                                   ev.type === 'cost' && ev.id > 0
                                     ? `<button type="button" class="btn btn-sm" data-mark-paid-id="${ev.id}">Mark Paid</button>`
                                     : ''
                                 }
                               </td>
                             </tr>`
                         )
                         .join('')}
                     </tbody>
                   </table>
                 </div>`
          }
        </section>

        <div style="display:flex;flex-direction:column;gap:18px;">
          <section class="panel">
            <h2 class="panel-title">50 / 30 / 20 Monthly Health</h2>
            <p class="panel-desc">Normalized monthly income (${fmt(h.monthlyIncomeCents)}) split across Needs, Wants, and Savings.</p>
            <div class="split-bar" aria-label="Needs, wants, and savings allocation">
              <div class="split-seg-needs" style="width:${Math.max(0, Math.min(100, h.needsPct))}%"></div>
              <div class="split-seg-wants" style="width:${Math.max(0, Math.min(100 - Math.max(0, h.needsPct), h.wantsPct))}%"></div>
              <div class="split-seg-savings" style="width:${Math.max(0, h.savingsPct)}%"></div>
            </div>
            <div style="display:flex;flex-direction:column;gap:7px;font-size:13px;">
              <div style="display:flex;justify-content:space-between;">
                <span><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:var(--accent);margin-right:6px;"></span>Essential Needs (Target ≤50%)</span>
                <strong class="num">${h.needsPct}% · ${fmt(h.monthlyEssentialCents)}</strong>
              </div>
              <div style="display:flex;justify-content:space-between;">
                <span><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:var(--warning);margin-right:6px;"></span>Flexible Wants (Target ≤30%)</span>
                <strong class="num">${h.wantsPct}% · ${fmt(h.monthlyFlexibleCents)}</strong>
              </div>
              <div style="display:flex;justify-content:space-between;">
                <span><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:var(--info);margin-right:6px;"></span>Surplus &amp; Savings (Target ≥20%)</span>
                <strong class="num">${h.savingsPct}% · ${fmt(h.monthlySurplusCents)}</strong>
              </div>
            </div>
          </section>

          <section class="panel">
            <h2 class="panel-title">Paycheck &amp; Subscription Insights</h2>
            <div style="display:flex;flex-direction:column;gap:10px;margin-top:10px;">
              ${
                snap.bonusMonths.length > 0
                  ? `<div class="callout callout-accent">
                       <div>
                         <strong>3-Paycheck Bonus Months Detected</strong>
                         <div style="font-size:12.5px;color:var(--text-secondary);">
                           ${snap.bonusMonths.map((b) => `${escapeHtml(b.label)} (+${fmt(b.extraCents)})`).join(' · ')}
                         </div>
                       </div>
                     </div>`
                  : `<div class="callout">
                       <div>
                         <strong>Pay Frequency: ${escapeHtml(snap.paySummary.frequencyLabel)}</strong>
                         <div style="font-size:12.5px;color:var(--text-secondary);">${snap.paySummary.paychecksPerYear} paychecks/year · ${fmt(snap.paySummary.annualIncomeCents)}/yr</div>
                       </div>
                     </div>`
              }
              <div class="callout">
                <div>
                  <strong>Recurring Flexible &amp; Subscription Audit</strong>
                  <div style="font-size:12.5px;color:var(--text-secondary);">
                    ${snap.subscriptionAudit.count} active subscriptions/wants totaling <strong class="num">${fmt(snap.subscriptionAudit.monthlyCents)}/mo</strong> (${fmt(snap.subscriptionAudit.annualCents)}/yr)
                  </div>
                </div>
                <button type="button" class="btn btn-sm" id="btn-overview-to-import">Import Bank CSV</button>
              </div>
              ${
                snap.debtSummary && snap.debtSummary.count > 0
                  ? `<div class="callout" style="flex-direction:column;align-items:stretch;gap:8px;">
                       <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                         <strong>Debt Payoff Progress (${snap.debtSummary.count})</strong>
                         <span class="num" style="font-weight:700;">${fmt(snap.debtSummary.totalRemainingCents)} left</span>
                       </div>
                       <div class="split-bar" style="height:8px;margin:0;">
                         <div class="split-seg-needs" style="width:${snap.debtSummary.overallProgressPct}%"></div>
                       </div>
                       <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--text-secondary);">
                         <span>${snap.debtSummary.overallProgressPct}% paid off (${fmt(snap.debtSummary.totalPaidCents)} of ${fmt(snap.debtSummary.totalOriginalCents)})</span>
                         <button type="button" class="btn btn-ghost btn-sm" id="btn-overview-to-debts">View Plans →</button>
                       </div>
                     </div>`
                  : ''
              }
            </div>
          </section>
        </div>
      </div>
    `;

    renderRunwayChart({
      canvas: document.getElementById('overview-runway-canvas'),
      tooltipEl: document.getElementById('overview-runway-tooltip'),
      days: snap.runwayDays,
      safetyBufferCents: bal.safetyBufferCents,
      currency: getCurrency()
    });

    document.getElementById('btn-overview-manage-costs').onclick = () => {
      appState.activeView = 'costs';
      render();
    };
    document.getElementById('btn-overview-to-import').onclick = () => {
      appState.activeView = 'import';
      render();
    };
    const toDebtsBtn = document.getElementById('btn-overview-to-debts');
    if (toDebtsBtn) {
      toDebtsBtn.onclick = () => {
        appState.costFilter = 'debt';
        appState.activeView = 'costs';
        render();
      };
    }
    container.querySelectorAll('[data-mark-paid-id]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const res = await api.markCostPaid(btn.dataset.markPaidId, st.today);
          appState.serverState = res.state;
          render();
          showToast(`Marked "${res.cost.name}" paid and updated balance.`);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });
  }

  // =========================================================
  // VIEW 2: PAY & INCOME
  // =========================================================
  function renderPayView(container, st) {
    const primary = st.incomes.find((i) => i.is_primary === 1) || st.incomes[0];
    const extraIncomes = st.incomes.filter((i) => !primary || i.id !== primary.id);
    const startBal = Number.parseInt(st.settings.starting_balance_cents || '0', 10) || 0;

    container.innerHTML = `
      <div class="grid-2">
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">Primary Paycheck &amp; Checking Balance</h2>
              <p class="panel-desc">Changes immediately recalculate per-paycheck bill reserves and your 90-day forecast.</p>
            </div>
          </div>
          <form id="form-edit-primary-pay" style="display:flex;flex-direction:column;gap:14px;">
            <div class="form-grid-2">
              <div class="field">
                <label for="edit-pay-name">Label</label>
                <input id="edit-pay-name" class="input" type="text" value="${escapeHtml(primary?.name || 'Primary Paycheck')}" required />
              </div>
              <div class="field">
                <label for="edit-pay-amount">Take-Home Amount</label>
                <div class="input-money-wrap">
                  <span class="input-money-prefix">$</span>
                  <input id="edit-pay-amount" class="input num" type="text" inputmode="decimal" value="${primary ? centsToDecimalString(primary.amount_cents) : ''}" required />
                </div>
              </div>
            </div>
            <div class="form-grid-2">
              <div class="field">
                <label for="edit-pay-frequency">Pay Frequency</label>
                <select id="edit-pay-frequency" class="select">
                  ${PAY_FREQUENCIES.map(
                    (f) => `<option value="${f.value}" ${primary?.frequency === f.value ? 'selected' : ''}>${f.title} (${f.sub})</option>`
                  ).join('')}
                </select>
              </div>
              <div class="field">
                <label for="edit-pay-date">Anchor / Next Payday</label>
                <input id="edit-pay-date" class="input" type="date" value="${escapeHtml(primary?.anchor_date || st.today)}" required />
              </div>
            </div>
            <div class="field">
              <label for="edit-starting-balance">Current Checking Balance</label>
              <div class="input-money-wrap">
                <span class="input-money-prefix">$</span>
                <input id="edit-starting-balance" class="input num" type="text" inputmode="decimal" value="${centsToDecimalString(startBal)}" required />
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="btn btn-primary" id="btn-save-primary-pay">Save Pay Settings</button>
            </div>
          </form>
        </section>

        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">Add Extra or One-Time Income</h2>
              <p class="panel-desc">Track freelance retainers, partner pay, bonuses, or expected tax refunds.</p>
            </div>
          </div>
          <form id="form-add-income" style="display:flex;flex-direction:column;gap:14px;">
            <div class="form-grid-2">
              <div class="field">
                <label for="add-inc-name">Income Name</label>
                <input id="add-inc-name" class="input" type="text" placeholder="e.g. Side Project or Tax Refund" required />
              </div>
              <div class="field">
                <label for="add-inc-amount">Amount</label>
                <div class="input-money-wrap">
                  <span class="input-money-prefix">$</span>
                  <input id="add-inc-amount" class="input num" type="text" inputmode="decimal" placeholder="450.00" required />
                </div>
              </div>
            </div>
            <div class="form-grid-2">
              <div class="field">
                <label for="add-inc-frequency">Frequency</label>
                <select id="add-inc-frequency" class="select">
                  <option value="once">One-Time</option>
                  ${FREQUENCY_OPTIONS.filter((f) => f.value !== 'custom').map(
                    (f) => `<option value="${f.value}" ${f.value === 'monthly' ? 'selected' : ''}>${f.label}</option>`
                  ).join('')}
                </select>
              </div>
              <div class="field">
                <label for="add-inc-date">Date / Next Payout</label>
                <input id="add-inc-date" class="input" type="date" value="${escapeHtml(st.today)}" required />
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="btn btn-primary" id="btn-add-income">+ Add Income Stream</button>
            </div>
          </form>
        </section>
      </div>

      <section class="panel">
        <div class="panel-header">
          <h2 class="panel-title">Additional Income Streams (${extraIncomes.length})</h2>
        </div>
        ${
          extraIncomes.length === 0
            ? `<div class="empty-state">No secondary income streams configured yet.</div>`
            : `<div class="table-wrap">
                 <table class="data-table">
                   <thead>
                     <tr>
                       <th>Name</th>
                       <th>Frequency</th>
                       <th>Next Date</th>
                       <th class="text-right">Amount</th>
                       <th>Status</th>
                       <th class="text-right">Actions</th>
                     </tr>
                   </thead>
                   <tbody>
                     ${extraIncomes
                       .map(
                         (inc) => `
                           <tr>
                             <td><strong>${escapeHtml(inc.name)}</strong></td>
                             <td><span class="badge">${escapeHtml(inc.frequency)}</span></td>
                             <td class="num">${escapeHtml(formatShortDate(inc.anchor_date))}</td>
                             <td class="text-right num">${fmt(inc.amount_cents)}</td>
                             <td><span class="badge ${inc.active ? 'badge-accent' : ''}">${inc.active ? 'Active' : 'Paused'}</span></td>
                             <td class="text-right">
                               <button type="button" class="btn btn-sm" data-toggle-inc="${inc.id}" data-active="${inc.active}">${inc.active ? 'Pause' : 'Resume'}</button>
                               <button type="button" class="btn btn-ghost btn-sm" data-del-inc="${inc.id}">Delete</button>
                             </td>
                           </tr>`
                       )
                       .join('')}
                   </tbody>
                 </table>
               </div>`
        }
      </section>
    `;

    document.getElementById('form-edit-primary-pay').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const amount_cents = parseMoneyInputToCents(document.getElementById('edit-pay-amount').value);
        const starting_balance_cents = parseMoneyInputToCents(document.getElementById('edit-starting-balance').value);
        if (!amount_cents || amount_cents <= 0) throw new Error('Paycheck amount must be > $0.00');
        const res = await api.savePaySetup({
          name: document.getElementById('edit-pay-name').value,
          amount_cents,
          frequency: document.getElementById('edit-pay-frequency').value,
          anchor_date: document.getElementById('edit-pay-date').value,
          starting_balance_cents: starting_balance_cents ?? 0,
          completeOnboarding: true
        });
        appState.serverState = res.state;
        syncDraftsFromState();
        render();
        showToast('Paycheck schedule and balance saved.');
      } catch (err) {
        showToast(err.message, true);
      }
    };

    document.getElementById('form-add-income').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const amount_cents = parseMoneyInputToCents(document.getElementById('add-inc-amount').value);
        if (!amount_cents || amount_cents <= 0) throw new Error('Income amount must be > $0.00');
        const res = await api.createIncome({
          name: document.getElementById('add-inc-name').value,
          amount_cents,
          frequency: document.getElementById('add-inc-frequency').value,
          anchor_date: document.getElementById('add-inc-date').value,
          is_primary: 0
        });
        appState.serverState = res.state;
        render();
        showToast(`Added income "${res.income.name}".`);
      } catch (err) {
        showToast(err.message, true);
      }
    };

    container.querySelectorAll('[data-toggle-inc]').forEach((btn) => {
      btn.onclick = async () => {
        const inc = st.incomes.find((i) => String(i.id) === btn.dataset.toggleInc);
        if (!inc) return;
        try {
          const res = await api.updateIncome(inc.id, { ...inc, active: inc.active ? 0 : 1 });
          appState.serverState = res.state;
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });

    container.querySelectorAll('[data-del-inc]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const res = await api.deleteIncome(btn.dataset.delInc);
          appState.serverState = res.state;
          render();
          showToast('Income stream removed.');
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });
  }

  // =========================================================
  // VIEW 3: COSTS & BILLS
  // =========================================================
  function renderCostsView(container, st) {
    const snap = st.snapshot;
    const allCosts = snap.enrichedCosts || [];
    const debtSummary = snap.debtSummary || { count: 0, debts: [] };
    const search = appState.costSearch.trim().toLowerCase();

    const filtered = allCosts.filter((c) => {
      if (appState.costFilter === 'recurring' && c.cost_type !== 'recurring') return false;
      if (appState.costFilter === 'once' && c.cost_type !== 'once') return false;
      if (appState.costFilter === 'debt' && !c.isDebt) return false;
      if (appState.costFilter === 'essential' && c.is_essential === 0) return false;
      if (appState.costFilter === 'flexible' && c.is_essential !== 0) return false;
      if (search && !`${c.name} ${c.category} ${c.frequencyLabel}`.toLowerCase().includes(search)) {
        return false;
      }
      return true;
    });

    const filters = [
      { id: 'all', label: `All (${allCosts.length})` },
      { id: 'recurring', label: 'Recurring' },
      { id: 'once', label: 'One-Time' },
      { id: 'debt', label: `Debt Payoff (${debtSummary.count})` },
      { id: 'essential', label: 'Essential' },
      { id: 'flexible', label: 'Flexible' }
    ];

    container.innerHTML = `
      <div class="callout">
        <div>
          <strong>Subscription &amp; Recurring Audit:</strong>
          <span>${snap.subscriptionAudit.count} recurring non-housing/flexible charges = <strong class="num">${fmt(snap.subscriptionAudit.monthlyCents)}/mo</strong> (${fmt(snap.subscriptionAudit.annualCents)}/yr). Total reserve across all recurring bills: <strong class="num">${fmt(snap.balancing.recurringReservePerPaycheckCents)}/paycheck</strong>.</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" id="btn-costs-add-debt">+ Debt Payoff Plan</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-costs-add">+ Add Cost</button>
        </div>
      </div>

      ${
        debtSummary.count > 0
          ? `<section class="panel" style="margin-bottom:18px;">
               <div class="panel-header" style="margin-bottom:12px;">
                 <div>
                   <h2 class="panel-title">Debt Payoff Plans (${debtSummary.count})</h2>
                   <p class="panel-desc">Total remaining: <strong class="num">${fmt(debtSummary.totalRemainingCents)}</strong> of ${fmt(debtSummary.totalOriginalCents)} (${debtSummary.overallProgressPct}% paid off). Each Mark Paid deducts from your balance and retires at $0.00.</p>
                 </div>
               </div>
               <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;">
                 ${debtSummary.debts
                   .map(
                     (d) => `
                       <div style="border:1px solid var(--border);border-radius:var(--radius-md);padding:14px;display:flex;flex-direction:column;gap:8px;">
                         <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                           <div>
                             <strong>${escapeHtml(d.name)}</strong>
                             <div style="font-size:12px;color:var(--text-secondary);">
                               ${escapeHtml(d.frequencyLabel)} · ${fmt(d.amountCents)}/pmt${d.aprBps > 0 ? ` · ${(d.aprBps / 100).toFixed(2)}% APR` : ''}
                             </div>
                           </div>
                           <span class="badge badge-accent num">${d.progressPct}%</span>
                         </div>
                         <div class="split-bar" style="height:8px;margin:2px 0;">
                           <div class="split-seg-needs" style="width:${d.progressPct}%"></div>
                         </div>
                         <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--text-secondary);">
                           <span>Remaining: <strong class="num" style="color:var(--text-primary);">${fmt(d.remainingCents)}</strong></span>
                           <span>${d.paymentsRemaining !== null ? `${d.paymentsRemaining} pmts left` : ''}${d.estimatedPayoffDate ? ` · ${escapeHtml(formatShortDate(d.estimatedPayoffDate))}` : ''}</span>
                         </div>
                       </div>`
                   )
                   .join('')}
               </div>
             </section>`
          : ''
      }

      <section class="panel">
        <div class="toolbar-row" style="margin-bottom:14px;">
          <div class="filter-tabs" role="tablist">
            ${filters
              .map(
                (f) => `<button type="button" id="cost-filter-${f.id}" class="filter-tab ${appState.costFilter === f.id ? 'is-active' : ''}" data-cost-filter="${f.id}">${f.label}</button>`
              )
              .join('')}
          </div>
          <div style="min-width:240px;">
            <label for="cost-search-input" class="sr-only">Search costs</label>
            <input id="cost-search-input" class="input" type="search" placeholder="Search bills or categories..." value="${escapeHtml(appState.costSearch)}" />
          </div>
        </div>

        ${
          filtered.length === 0
            ? `<div class="empty-state">No costs match this filter. Click "+ Add Cost" to add a one-time, recurring, or debt payoff expense.</div>`
            : `<div class="table-wrap">
                 <table class="data-table">
                   <thead>
                     <tr>
                       <th>Cost</th>
                       <th>Schedule</th>
                       <th>Category</th>
                       <th>Next Date</th>
                       <th class="text-right">Amount</th>
                       <th class="text-right">Per Paycheck</th>
                       <th class="text-right">Actions</th>
                     </tr>
                   </thead>
                   <tbody>
                     ${filtered
                       .map(
                         (c) => `
                           <tr style="${c.paid ? 'opacity:0.6;' : ''}">
                             <td>
                               <strong>${escapeHtml(c.name)}</strong>
                               ${c.isDebt ? `<span class="badge badge-info num">Debt · ${fmt(c.debtRemainingCents)} left</span>` : ''}
                               ${c.is_essential ? '' : '<span class="badge badge-warning">Flexible</span>'}
                               ${c.paid ? '<span class="badge badge-accent">Paid</span>' : ''}
                             </td>
                             <td><span class="badge ${c.cost_type === 'once' ? 'badge-info' : 'badge-accent'}">${escapeHtml(c.frequencyLabel)}</span></td>
                             <td>${escapeHtml(c.category)}</td>
                             <td class="num">${escapeHtml(formatShortDate(c.due_date))}</td>
                             <td class="text-right num">${fmt(c.amount_cents)}</td>
                             <td class="text-right num">${c.cost_type === 'once' ? 'One-Time' : fmt(c.perPaycheckCents)}</td>
                             <td class="text-right" style="white-space:nowrap;">
                               ${!c.paid ? `<button type="button" class="btn btn-sm" data-pay-cost="${c.id}">Mark Paid</button>` : ''}
                               <button type="button" class="btn btn-ghost btn-sm" data-edit-cost="${c.id}">Edit</button>
                               <button type="button" class="btn btn-ghost btn-sm" data-delete-cost="${c.id}">Delete</button>
                             </td>
                           </tr>`
                       )
                       .join('')}
                   </tbody>
                 </table>
               </div>`
        }
      </section>
    `;

    document.getElementById('btn-costs-add').onclick = () => openCostModal(null);
    document.getElementById('btn-costs-add-debt').onclick = () => openCostModal(null, { initialType: 'debt' });
    container.querySelectorAll('[data-cost-filter]').forEach((btn) => {
      btn.onclick = () => {
        appState.costFilter = btn.dataset.costFilter;
        render();
      };
    });
    const searchEl = document.getElementById('cost-search-input');
    searchEl.oninput = () => {
      appState.costSearch = searchEl.value;
      render();
      const restored = document.getElementById('cost-search-input');
      if (restored) {
        restored.focus();
        restored.setSelectionRange(restored.value.length, restored.value.length);
      }
    };
    container.querySelectorAll('[data-pay-cost]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const res = await api.markCostPaid(btn.dataset.payCost, st.today);
          appState.serverState = res.state;
          render();
          if (res.cost.is_debt === 1 && res.cost.debt_balance_cents === 0) {
            showToast(`"${res.cost.name}" is completely paid off and retired!`);
          } else {
            showToast(`Marked "${res.cost.name}" paid.`);
          }
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });
    container.querySelectorAll('[data-edit-cost]').forEach((btn) => {
      btn.onclick = () => {
        const cost = st.costs.find((c) => String(c.id) === btn.dataset.editCost);
        if (cost) openCostModal(cost);
      };
    });
    container.querySelectorAll('[data-delete-cost]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const res = await api.deleteCost(btn.dataset.deleteCost);
          appState.serverState = res.state;
          render();
          showToast('Cost deleted.');
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });
  }

  function addMonthsISOClient(iso, months) {
    const [y, m, d] = (iso || '2026-01-01').split('-').map(Number);
    const total = y * 12 + (m - 1) + months;
    const ny = Math.floor(total / 12);
    const nm = (total % 12 + 12) % 12 + 1;
    const maxDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
    return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}-${String(Math.min(d, maxDay)).padStart(2, '0')}`;
  }

  function openCostModal(existingCost, options = {}) {
    const st = appState.serverState;
    const isEdit = Boolean(existingCost);
    const defaultTarget = addMonthsISOClient(st.today, 6);
    const initialMode = existingCost
      ? existingCost.is_debt === 1
        ? 'debt'
        : existingCost.cost_type
      : options.initialType || 'recurring';

    const initial = existingCost
      ? {
          name: existingCost.name,
          amount: centsToDecimalString(existingCost.amount_cents),
          cost_type: initialMode,
          frequency: existingCost.frequency,
          interval_count: existingCost.interval_count || 1,
          interval_unit: existingCost.interval_unit || 'months',
          due_date: existingCost.due_date,
          end_date: existingCost.end_date || '',
          category: existingCost.category || 'General',
          is_essential: existingCost.is_essential !== 0,
          notes: existingCost.notes || '',
          debt_balance:
            existingCost.debt_balance_cents != null
              ? centsToDecimalString(existingCost.debt_balance_cents)
              : '',
          debt_apr: existingCost.debt_apr_bps ? (existingCost.debt_apr_bps / 100).toFixed(2) : '0',
          debt_target_date: existingCost.debt_target_date || defaultTarget
        }
      : {
          name: '',
          amount: '',
          cost_type: initialMode,
          frequency: 'monthly',
          interval_count: 1,
          interval_unit: 'months',
          due_date: st.today,
          end_date: '',
          category: initialMode === 'debt' ? 'Debt' : 'General',
          is_essential: true,
          notes: '',
          debt_balance: '',
          debt_apr: '0',
          debt_target_date: defaultTarget
        };

    openModal(
      isEdit ? `Edit Cost — ${existingCost.name}` : 'Add Cost or Debt Payoff Plan',
      `
        <form id="modal-cost-form" style="display:flex;flex-direction:column;gap:14px;">
          <div class="segmented" role="group" aria-label="Cost type">
            <button type="button" id="modal-type-once" class="segmented-btn ${initial.cost_type === 'once' ? 'is-selected' : ''}">One-Time Cost</button>
            <button type="button" id="modal-type-recurring" class="segmented-btn ${initial.cost_type === 'recurring' ? 'is-selected' : ''}">Recurring Cost</button>
            <button type="button" id="modal-type-debt" class="segmented-btn ${initial.cost_type === 'debt' ? 'is-selected' : ''}">Debt Payoff</button>
          </div>

          <div class="form-grid-2">
            <div class="field">
              <label for="modal-cost-name">Cost Name</label>
              <input id="modal-cost-name" class="input" type="text" placeholder="${initial.cost_type === 'debt' ? 'e.g. Credit Card Payoff' : ''}" value="${escapeHtml(initial.name)}" required />
            </div>
            <div class="field">
              <label for="modal-cost-amount" id="modal-amount-label">${initial.cost_type === 'debt' ? 'Calculated Payment' : 'Amount'}</label>
              <div class="input-money-wrap">
                <span class="input-money-prefix">$</span>
                <input id="modal-cost-amount" class="input num" type="text" inputmode="decimal" value="${escapeHtml(initial.amount)}" ${initial.cost_type === 'debt' ? 'readonly style="background:var(--surface-subtle);"' : ''} required />
              </div>
            </div>
          </div>

          <div id="modal-debt-wrap" ${initial.cost_type === 'debt' ? '' : 'hidden'} style="display:flex;flex-direction:column;gap:12px;padding:12px;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--surface-subtle);">
            <div class="form-grid-3">
              <div class="field">
                <label for="modal-debt-balance">Total Balance Owed</label>
                <div class="input-money-wrap">
                  <span class="input-money-prefix">$</span>
                  <input id="modal-debt-balance" class="input num" type="text" inputmode="decimal" placeholder="1300.00" value="${escapeHtml(initial.debt_balance)}" />
                </div>
              </div>
              <div class="field">
                <label for="modal-debt-apr">APR % (Optional)</label>
                <input id="modal-debt-apr" class="input num" type="number" step="0.01" min="0" max="100" value="${escapeHtml(initial.debt_apr)}" />
              </div>
              <div class="field">
                <label for="modal-debt-target-date">Target Payoff Date</label>
                <input id="modal-debt-target-date" class="input" type="date" value="${escapeHtml(initial.debt_target_date)}" />
              </div>
            </div>
            <div id="modal-debt-preview" style="font-size:12.5px;color:var(--text-secondary);">
              Enter your balance owed and target payoff date to calculate each payment automatically.
            </div>
          </div>

          <div class="form-grid-2">
            <div class="field">
              <label for="modal-cost-category">Category</label>
              <select id="modal-cost-category" class="select">
                ${CATEGORIES.filter((c) => c !== 'Income')
                  .map((c) => `<option value="${c}" ${initial.category === c ? 'selected' : ''}>${c}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="field">
              <label for="modal-cost-essential">Priority</label>
              <select id="modal-cost-essential" class="select">
                <option value="1" ${initial.is_essential ? 'selected' : ''}>Essential (Need)</option>
                <option value="0" ${!initial.is_essential ? 'selected' : ''}>Flexible (Want)</option>
              </select>
            </div>
          </div>

          <div class="form-grid-2">
            <div class="field">
              <label for="modal-cost-date" id="modal-date-label">${initial.cost_type === 'debt' ? 'First Payment Date' : 'Due / Scheduled Date'}</label>
              <input id="modal-cost-date" class="input" type="date" value="${escapeHtml(initial.due_date)}" required />
            </div>
            <div class="field" id="modal-freq-wrap" ${initial.cost_type === 'once' ? 'hidden' : ''}>
              <label for="modal-cost-frequency">Frequency</label>
              <select id="modal-cost-frequency" class="select">
                ${FREQUENCY_OPTIONS.map(
                  (f) => `<option value="${f.value}" ${initial.frequency === f.value ? 'selected' : ''}>${f.label}</option>`
                ).join('')}
              </select>
            </div>
          </div>

          <div class="form-grid-3" id="modal-custom-wrap" ${initial.cost_type !== 'once' && initial.frequency === 'custom' ? '' : 'hidden'}>
            <div class="field">
              <label for="modal-interval-count">Every</label>
              <input id="modal-interval-count" class="input num" type="number" min="1" max="365" value="${initial.interval_count}" />
            </div>
            <div class="field">
              <label for="modal-interval-unit">Unit</label>
              <select id="modal-interval-unit" class="select">
                <option value="days" ${initial.interval_unit === 'days' ? 'selected' : ''}>Days</option>
                <option value="weeks" ${initial.interval_unit === 'weeks' ? 'selected' : ''}>Weeks</option>
                <option value="months" ${initial.interval_unit === 'months' ? 'selected' : ''}>Months</option>
              </select>
            </div>
            <div class="field" id="modal-end-date-wrap" ${initial.cost_type === 'debt' ? 'hidden' : ''}>
              <label for="modal-cost-end-date">End Date (Optional)</label>
              <input id="modal-cost-end-date" class="input" type="date" value="${escapeHtml(initial.end_date)}" />
            </div>
          </div>

          <div class="field">
            <label for="modal-cost-notes">Notes (Optional)</label>
            <input id="modal-cost-notes" class="input" type="text" value="${escapeHtml(initial.notes)}" placeholder="Account or autopay details" />
          </div>

          <div class="modal-footer">
            <button type="button" class="btn" id="btn-modal-cost-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary" id="btn-modal-cost-save">${isEdit ? 'Save Changes' : 'Add Cost'}</button>
          </div>
        </form>
      `,
      (root) => {
        let costType = initial.cost_type;
        const onceBtn = root.querySelector('#modal-type-once');
        const recBtn = root.querySelector('#modal-type-recurring');
        const debtBtn = root.querySelector('#modal-type-debt');
        const freqWrap = root.querySelector('#modal-freq-wrap');
        const freqSelect = root.querySelector('#modal-cost-frequency');
        const customWrap = root.querySelector('#modal-custom-wrap');
        const debtWrap = root.querySelector('#modal-debt-wrap');
        const endDateWrap = root.querySelector('#modal-end-date-wrap');
        const amountEl = root.querySelector('#modal-cost-amount');
        const amountLabel = root.querySelector('#modal-amount-label');
        const dateLabel = root.querySelector('#modal-date-label');
        const catSelect = root.querySelector('#modal-cost-category');
        const debtBalEl = root.querySelector('#modal-debt-balance');
        const debtAprEl = root.querySelector('#modal-debt-apr');
        const debtTargetEl = root.querySelector('#modal-debt-target-date');
        const debtPreviewEl = root.querySelector('#modal-debt-preview');
        const dateEl = root.querySelector('#modal-cost-date');
        const countEl = root.querySelector('#modal-interval-count');
        const unitEl = root.querySelector('#modal-interval-unit');

        let previewReqSeq = 0;

        const recalcDebtPlan = async () => {
          if (costType !== 'debt') return;
          const balCents = parseMoneyInputToCents(debtBalEl.value);
          const targetDate = debtTargetEl.value;
          const firstDate = dateEl.value;
          if (!balCents || balCents <= 0 || !targetDate || !firstDate) {
            debtPreviewEl.textContent = 'Enter balance owed, first payment date, and target payoff date.';
            return;
          }
          if (targetDate < firstDate) {
            debtPreviewEl.innerHTML = '<span style="color:var(--danger);">Target payoff date must be on or after the first payment date.</span>';
            return;
          }
          const reqId = ++previewReqSeq;
          try {
            const res = await api.previewDebtPlan({
              balance_cents: balCents,
              apr: debtAprEl.value || '0',
              frequency: freqSelect.value,
              interval_count: Number(countEl.value) || 1,
              interval_unit: unitEl.value,
              first_payment_date: firstDate,
              target_date: targetDate
            });
            if (reqId !== previewReqSeq) return;
            const p = res.plan;
            amountEl.value = centsToDecimalString(p.paymentCents);
            debtPreviewEl.innerHTML = `<strong class="num" style="color:var(--accent);">${p.paymentCount} payment${p.paymentCount === 1 ? '' : 's'}</strong> of <strong class="num">${fmt(p.paymentCents)}</strong> · Total interest: <strong class="num">${fmt(p.totalInterestCents)}</strong> · Paid off by <strong>${escapeHtml(formatShortDate(p.payoffDate))}</strong>`;
          } catch (err) {
            if (reqId !== previewReqSeq) return;
            debtPreviewEl.innerHTML = `<span style="color:var(--danger);">${escapeHtml(err.message)}</span>`;
          }
        };

        const syncVisibility = () => {
          const isDebt = costType === 'debt';
          onceBtn.classList.toggle('is-selected', costType === 'once');
          recBtn.classList.toggle('is-selected', costType === 'recurring');
          debtBtn.classList.toggle('is-selected', isDebt);
          freqWrap.hidden = costType === 'once';
          customWrap.hidden = costType === 'once' || freqSelect.value !== 'custom';
          debtWrap.hidden = !isDebt;
          debtWrap.style.display = isDebt ? 'flex' : 'none';
          if (endDateWrap) endDateWrap.hidden = isDebt;
          amountEl.readOnly = isDebt;
          amountEl.style.background = isDebt ? 'var(--surface-subtle)' : '';
          amountLabel.textContent = isDebt ? 'Calculated Payment' : 'Amount';
          dateLabel.textContent = isDebt ? 'First Payment Date' : 'Due / Scheduled Date';
          if (isDebt) {
            recalcDebtPlan();
          }
        };

        onceBtn.onclick = () => {
          costType = 'once';
          syncVisibility();
        };
        recBtn.onclick = () => {
          costType = 'recurring';
          if (freqSelect.value === 'once') freqSelect.value = 'monthly';
          syncVisibility();
        };
        debtBtn.onclick = () => {
          costType = 'debt';
          if (freqSelect.value === 'once') freqSelect.value = 'monthly';
          if (catSelect.value === 'General') catSelect.value = 'Debt';
          syncVisibility();
        };

        freqSelect.onchange = syncVisibility;
        [debtBalEl, debtAprEl, debtTargetEl, dateEl, countEl, unitEl].forEach((el) => {
          if (el) el.addEventListener('input', recalcDebtPlan);
        });
        syncVisibility();

        root.querySelector('#btn-modal-cost-cancel').onclick = closeModal;

        root.querySelector('#modal-cost-form').onsubmit = async (e) => {
          e.preventDefault();
          try {
            const isDebt = costType === 'debt';
            const amount_cents = parseMoneyInputToCents(amountEl.value);
            if (!isDebt && (!amount_cents || amount_cents <= 0)) {
              throw new Error('Enter a valid amount > $0.00');
            }
            const payload = {
              name: root.querySelector('#modal-cost-name').value,
              cost_type: costType === 'once' ? 'once' : 'recurring',
              frequency: costType === 'once' ? 'once' : freqSelect.value,
              interval_count: Number(countEl.value) || 1,
              interval_unit: unitEl.value,
              due_date: dateEl.value,
              end_date: isDebt ? null : root.querySelector('#modal-cost-end-date').value || null,
              category: catSelect.value,
              is_essential: root.querySelector('#modal-cost-essential').value === '1' ? 1 : 0,
              notes: root.querySelector('#modal-cost-notes').value
            };
            if (amount_cents && amount_cents > 0) {
              payload.amount_cents = amount_cents;
            }
            if (isDebt) {
              const balCents = parseMoneyInputToCents(debtBalEl.value);
              if (!balCents || balCents <= 0) {
                throw new Error('Enter a valid total balance owed > $0.00');
              }
              if (!debtTargetEl.value) {
                throw new Error('Target payoff date is required');
              }
              payload.is_debt = 1;
              payload.debt_balance_cents = balCents;
              if (!isEdit || existingCost.is_debt !== 1) {
                payload.debt_original_cents = balCents;
              }
              payload.debt_apr = debtAprEl.value || '0';
              payload.debt_target_date = debtTargetEl.value;
            } else {
              payload.is_debt = 0;
            }

            const res = isEdit
              ? await api.updateCost(existingCost.id, payload)
              : await api.createCost(payload);
            appState.serverState = res.state;
            closeModal();
            render();
            showToast(isEdit ? 'Cost updated.' : `Added "${res.cost.name}".`);
          } catch (err) {
            showToast(err.message, true);
          }
        };
      }
    );
  }

  // =========================================================
  // VIEW 4: TRANSACTIONS & IMPORT
  // =========================================================
  function renderImportView(container, st) {
    const prev = appState.importPreview;
    const suggestions = st.recurringSuggestions || [];
    const search = appState.txSearch.trim().toLowerCase();
    const txs = (st.transactions || []).filter((t) => {
      if (appState.txCategory !== 'all' && t.category !== appState.txCategory) return false;
      if (search && !`${t.description} ${t.category} ${t.notes}`.toLowerCase().includes(search)) return false;
      return true;
    });

    container.innerHTML = `
      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Import Bank Transactions</h2>
            <p class="panel-desc">Supports CSV, TSV, OFX, QFX, and JSON bank downloads. Re-importing overlapping statements automatically skips duplicates.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" id="btn-load-sample-csv">Load Sample CSV Statement</button>
            <button type="button" class="btn btn-sm" id="btn-load-sample-ofx">Load Sample OFX Statement</button>
            <button type="button" class="btn btn-sm" id="btn-toggle-paste-csv">${appState.showPasteCsv ? 'Hide Paste Box' : 'Paste CSV Text'}</button>
          </div>
        </div>

        <div class="dropzone" id="import-dropzone">
          <p style="margin:0 0 10px;font-weight:600;">Drag &amp; drop a bank statement (.csv, .tsv, .ofx, .qfx, .json)</p>
          <input type="file" id="import-file-input" accept=".csv,.tsv,.ofx,.qfx,.json,.txt" hidden />
          <button type="button" class="btn btn-primary" id="btn-browse-import">Choose Statement File...</button>
        </div>

        ${
          appState.showPasteCsv
            ? `<div style="margin-top:14px;display:flex;flex-direction:column;gap:8px;">
                 <label for="paste-csv-textarea" style="font-size:12.5px;font-weight:600;">Paste raw CSV / OFX content</label>
                 <textarea id="paste-csv-textarea" class="textarea mono" rows="5" placeholder="Date,Description,Amount&#10;2026-12-10,Trader Joes,-84.50"></textarea>
                 <div style="display:flex;justify-content:flex-end;">
                   <button type="button" class="btn btn-primary btn-sm" id="btn-preview-pasted">Preview Pasted Data</button>
                 </div>
               </div>`
            : ''
        }

        ${prev ? renderImportPreviewHTML(prev) : ''}
      </section>

      ${
        suggestions.length > 0
          ? `<section class="panel">
               <div class="panel-header" style="margin-bottom:10px;">
                 <div>
                   <h2 class="panel-title">Detected Recurring Charges (${suggestions.length})</h2>
                   <p class="panel-desc">Found repeated charges in your imported transactions that are not yet tracked in Costs &amp; Bills.</p>
                 </div>
               </div>
               <div style="display:flex;flex-direction:column;gap:8px;">
                 ${suggestions
                   .slice(0, 6)
                   .map(
                     (sug, idx) => `
                       <div class="callout callout-accent">
                         <div>
                           <strong>${escapeHtml(sug.name)}</strong>
                           <span class="badge">${escapeHtml(sug.category)}</span>
                           <span class="badge badge-info">${escapeHtml(sug.frequency)}</span>
                           <span style="margin-left:6px;font-size:12.5px;color:var(--text-secondary);">
                             Detected ${sug.occurrences}× (~every ${sug.medianIntervalDays} days) · Avg <strong class="num">${fmt(sug.amount_cents)}</strong>
                           </span>
                         </div>
                         <button type="button" class="btn btn-primary btn-sm" data-promote-idx="${idx}">+ Add to Recurring Costs</button>
                       </div>`
                   )
                   .join('')}
               </div>
             </section>`
          : ''
      }

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Transaction Ledger (${st.transactionStats.totalCount} total)</h2>
            <p class="panel-desc">
              Inflows: <strong class="num" style="color:var(--accent);">${fmt(st.transactionStats.totalInflowCents)}</strong> ·
              Outflows: <strong class="num">${fmt(st.transactionStats.totalOutflowCents)}</strong>
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <a class="btn btn-sm" href="./api/export/transactions.csv" id="btn-export-csv" style="text-decoration:none;">Export CSV</a>
            <button type="button" class="btn btn-primary btn-sm" id="btn-add-manual-tx">+ Log Transaction</button>
          </div>
        </div>

        <div class="toolbar-row" style="margin-bottom:12px;">
          <input id="tx-search-input" class="input" style="max-width:300px;" type="search" placeholder="Search merchant or notes..." value="${escapeHtml(appState.txSearch)}" />
          <select id="tx-category-filter" class="select" style="max-width:200px;">
            <option value="all">All Categories</option>
            ${CATEGORIES.map((c) => `<option value="${c}" ${appState.txCategory === c ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
        </div>

        ${
          txs.length === 0
            ? `<div class="empty-state">No transactions recorded yet. Import a bank statement above or click "+ Log Transaction".</div>`
            : `<div class="table-wrap">
                 <table class="data-table">
                   <thead>
                     <tr>
                       <th>Date</th>
                       <th>Description</th>
                       <th>Category</th>
                       <th>Source</th>
                       <th class="text-right">Amount</th>
                       <th class="text-right">Actions</th>
                     </tr>
                   </thead>
                   <tbody>
                     ${txs
                       .slice(0, 150)
                       .map(
                         (tx) => `
                           <tr>
                             <td class="num" style="white-space:nowrap;">${escapeHtml(tx.posted_date)}</td>
                             <td><strong>${escapeHtml(tx.description)}</strong></td>
                             <td>
                               <select class="select" style="padding:4px 8px;font-size:12px;width:auto;" data-tx-cat-id="${tx.id}">
                                 ${CATEGORIES.map((c) => `<option value="${c}" ${tx.category === c ? 'selected' : ''}>${c}</option>`).join('')}
                               </select>
                             </td>
                             <td><span class="badge">${escapeHtml(tx.source)}</span></td>
                             <td class="text-right num" style="font-weight:600;color:${tx.amount_cents >= 0 ? 'var(--accent)' : 'var(--text-primary)'};">
                               ${fmt(tx.amount_cents, { showPlus: true })}
                             </td>
                             <td class="text-right" style="white-space:nowrap;">
                               <button type="button" class="btn btn-ghost btn-sm" data-rule-desc="${escapeHtml(tx.description)}" data-rule-cat="${escapeHtml(tx.category)}" title="Always auto-categorize this merchant">Save Rule</button>
                               <button type="button" class="btn btn-ghost btn-sm" data-del-tx="${tx.id}">Delete</button>
                             </td>
                           </tr>`
                       )
                       .join('')}
                   </tbody>
                 </table>
               </div>`
        }
      </section>
    `;

    bindImportViewEvents(container, st);
  }

  function renderImportPreviewHTML(prev) {
    const headers = prev.headers || [];
    const m = prev.mapping || {};
    const makeColSelect = (id, selectedVal, allowNone = true) => `
      <select id="${id}" class="select" style="padding:5px 8px;font-size:12.5px;">
        ${allowNone ? `<option value="-1" ${selectedVal === -1 ? 'selected' : ''}>(None)</option>` : ''}
        ${headers.map((h, idx) => `<option value="${idx}" ${selectedVal === idx ? 'selected' : ''}>${escapeHtml(h || `Col ${idx + 1}`)}</option>`).join('')}
      </select>
    `;

    return `
      <div style="margin-top:18px;padding-top:18px;border-top:1px solid var(--border);">
        <div class="toolbar-row" style="margin-bottom:12px;">
          <div>
            <strong>Preview: ${escapeHtml(appState.importRaw.filename)}</strong>
            <span class="badge badge-info">${escapeHtml(prev.format.toUpperCase())}</span>
            <span class="badge badge-accent" id="import-new-badge">${prev.newCount} new</span>
            <span class="badge ${prev.duplicateCount > 0 ? 'badge-warning' : ''}" id="import-dup-badge">${prev.duplicateCount} duplicates skipped</span>
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-sm" id="btn-cancel-import">Cancel</button>
            <button type="button" class="btn btn-primary btn-sm" id="btn-commit-import" ${prev.newCount === 0 && prev.rows.length === 0 ? 'disabled' : ''}>
              Import ${prev.newCount} New Transaction${prev.newCount === 1 ? '' : 's'}
            </button>
          </div>
        </div>

        ${
          prev.format === 'csv' && headers.length > 0
            ? `<div class="panel" style="background:var(--surface-subtle);padding:12px 14px;margin-bottom:12px;">
                 <div class="form-grid-3" style="margin-bottom:10px;">
                   <div class="field"><label for="map-date-col">Date Column</label>${makeColSelect('map-date-col', m.dateCol, false)}</div>
                   <div class="field"><label for="map-desc-col">Description Column</label>${makeColSelect('map-desc-col', m.descCol, false)}</div>
                   <div class="field"><label for="map-amount-col">Single Amount Column</label>${makeColSelect('map-amount-col', m.amountCol, true)}</div>
                   <div class="field"><label for="map-debit-col">Debit Column (Optional)</label>${makeColSelect('map-debit-col', m.debitCol, true)}</div>
                   <div class="field"><label for="map-credit-col">Credit Column (Optional)</label>${makeColSelect('map-credit-col', m.creditCol, true)}</div>
                   <div class="field"><label for="map-category-col">Category Column (Optional)</label>${makeColSelect('map-category-col', m.categoryCol, true)}</div>
                 </div>
                 <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:12.5px;">
                   <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                     <input type="checkbox" id="map-invert-sign" ${m.invertSign ? 'checked' : ''} /> Invert +/- signs (for credit card exports)
                   </label>
                   <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                     <input type="checkbox" id="map-day-first" ${m.dayFirst ? 'checked' : ''} /> Day-first dates (DD/MM/YYYY)
                   </label>
                 </div>
               </div>`
            : ''
        }

        <div class="table-wrap" style="max-height:280px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-sm);">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Description</th>
                <th>Auto-Category</th>
                <th class="text-right">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${prev.rows
                .slice(0, 60)
                .map(
                  (r) => `
                    <tr style="${r.isDuplicate ? 'opacity:0.55;' : ''}">
                      <td class="num">${escapeHtml(r.posted_date)}</td>
                      <td>${escapeHtml(r.description)}</td>
                      <td><span class="badge">${escapeHtml(r.category)}</span></td>
                      <td class="text-right num" style="color:${r.amount_cents >= 0 ? 'var(--accent)' : 'var(--text-primary)'};">${fmt(r.amount_cents, { showPlus: true })}</td>
                      <td>${r.isDuplicate ? '<span class="badge badge-warning">Duplicate</span>' : '<span class="badge badge-accent">New</span>'}</td>
                    </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function bindImportViewEvents(container, st) {
    const fileInput = document.getElementById('import-file-input');
    const dropzone = document.getElementById('import-dropzone');

    const handleFile = async (file) => {
      if (!file) return;
      try {
        const content = await file.text();
        appState.importRaw = { filename: file.name, content };
        appState.importPreview = await api.previewImport({ filename: file.name, content });
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    };

    document.getElementById('btn-browse-import').onclick = () => fileInput.click();
    fileInput.onchange = () => handleFile(fileInput.files[0]);

    dropzone.ondragover = (e) => {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    };
    dropzone.ondragleave = () => dropzone.classList.remove('is-dragover');
    dropzone.ondrop = (e) => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
      if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
    };

    document.getElementById('btn-load-sample-csv').onclick = async () => {
      try {
        const res = await api.loadSampleImport('csv');
        appState.importRaw = { filename: res.filename, content: res.content };
        appState.importPreview = res.preview;
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    };

    document.getElementById('btn-load-sample-ofx').onclick = async () => {
      try {
        const res = await api.loadSampleImport('ofx');
        appState.importRaw = { filename: res.filename, content: res.content };
        appState.importPreview = res.preview;
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    };

    document.getElementById('btn-toggle-paste-csv').onclick = () => {
      appState.showPasteCsv = !appState.showPasteCsv;
      render();
    };

    const pasteBtn = document.getElementById('btn-preview-pasted');
    if (pasteBtn) {
      pasteBtn.onclick = async () => {
        const content = document.getElementById('paste-csv-textarea').value;
        if (!content.trim()) {
          showToast('Paste CSV or OFX text first.', true);
          return;
        }
        try {
          appState.importRaw = { filename: 'pasted-statement.csv', content };
          appState.importPreview = await api.previewImport({ filename: 'pasted-statement.csv', content });
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      };
    }

    if (appState.importPreview) {
      const rePreview = async () => {
        const mappingOverride = {
          dateCol: Number(document.getElementById('map-date-col')?.value ?? 0),
          descCol: Number(document.getElementById('map-desc-col')?.value ?? 1),
          amountCol: Number(document.getElementById('map-amount-col')?.value ?? -1),
          debitCol: Number(document.getElementById('map-debit-col')?.value ?? -1),
          creditCol: Number(document.getElementById('map-credit-col')?.value ?? -1),
          categoryCol: Number(document.getElementById('map-category-col')?.value ?? -1),
          invertSign: Boolean(document.getElementById('map-invert-sign')?.checked),
          dayFirst: Boolean(document.getElementById('map-day-first')?.checked)
        };
        try {
          appState.importPreview = await api.previewImport({
            filename: appState.importRaw.filename,
            content: appState.importRaw.content,
            mappingOverride
          });
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      };

      ['map-date-col', 'map-desc-col', 'map-amount-col', 'map-debit-col', 'map-credit-col', 'map-category-col', 'map-invert-sign', 'map-day-first'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.onchange = rePreview;
      });

      document.getElementById('btn-cancel-import').onclick = () => {
        appState.importPreview = null;
        render();
      };

      document.getElementById('btn-commit-import').onclick = async () => {
        try {
          const res = await api.commitImport({ rows: appState.importPreview.rows });
          appState.serverState = res.state;
          appState.importPreview = null;
          render();
          showToast(
            `Imported ${res.summary.inserted} new transaction(s); skipped ${res.summary.skippedDuplicates} duplicate(s).`
          );
        } catch (err) {
          showToast(err.message, true);
        }
      };
    }

    container.querySelectorAll('[data-promote-idx]').forEach((btn) => {
      btn.onclick = async () => {
        const sug = st.recurringSuggestions[Number(btn.dataset.promoteIdx)];
        if (!sug) return;
        try {
          const res = await api.createCost({
            name: sug.name,
            amount_cents: sug.amount_cents,
            cost_type: 'recurring',
            frequency: sug.frequency,
            due_date: st.today,
            category: sug.category,
            is_essential: sug.category === 'Subscriptions' ? 0 : 1,
            notes: 'Promoted from detected bank transactions'
          });
          appState.serverState = res.state;
          render();
          showToast(`Added "${sug.name}" to recurring costs.`);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });

    const txSearchEl = document.getElementById('tx-search-input');
    txSearchEl.oninput = () => {
      appState.txSearch = txSearchEl.value;
      render();
      const restored = document.getElementById('tx-search-input');
      if (restored) {
        restored.focus();
        restored.setSelectionRange(restored.value.length, restored.value.length);
      }
    };
    document.getElementById('tx-category-filter').onchange = (e) => {
      appState.txCategory = e.target.value;
      render();
    };

    document.getElementById('btn-add-manual-tx').onclick = () => openManualTxModal(st);

    container.querySelectorAll('[data-tx-cat-id]').forEach((sel) => {
      sel.onchange = async () => {
        try {
          const res = await api.updateTransaction(sel.dataset.txCatId, { category: sel.value });
          appState.serverState = res.state;
          render();
          showToast(`Category updated to ${sel.value}.`);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });

    container.querySelectorAll('[data-rule-desc]').forEach((btn) => {
      btn.onclick = async () => {
        const stem = btn.dataset.ruleDesc.split(/\s+/).slice(0, 2).join(' ');
        try {
          const res = await api.createRule({
            pattern: stem,
            category: btn.dataset.ruleCat,
            applyToExisting: true
          });
          appState.serverState = res.state;
          render();
          showToast(`Rule saved: "${stem}" → ${btn.dataset.ruleCat}.`);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });

    container.querySelectorAll('[data-del-tx]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const res = await api.deleteTransaction(btn.dataset.delTx);
          appState.serverState = res.state;
          render();
          showToast('Transaction deleted.');
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });
  }

  function openManualTxModal(st) {
    openModal(
      'Log Transaction',
      `
        <form id="modal-tx-form" style="display:flex;flex-direction:column;gap:14px;">
          <div class="form-grid-2">
            <div class="field">
              <label for="tx-kind">Type</label>
              <select id="tx-kind" class="select">
                <option value="expense">Expense (-)</option>
                <option value="income">Deposit / Income (+)</option>
              </select>
            </div>
            <div class="field">
              <label for="tx-date">Date</label>
              <input id="tx-date" class="input" type="date" value="${escapeHtml(st.today)}" required />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label for="tx-desc">Description / Merchant</label>
              <input id="tx-desc" class="input" type="text" placeholder="e.g. Trader Joes" required />
            </div>
            <div class="field">
              <label for="tx-amt">Amount</label>
              <div class="input-money-wrap">
                <span class="input-money-prefix">$</span>
                <input id="tx-amt" class="input num" type="text" inputmode="decimal" placeholder="48.50" required />
              </div>
            </div>
          </div>
          <div class="field">
            <label for="tx-cat">Category</label>
            <select id="tx-cat" class="select">
              <option value="">Auto-categorize by description</option>
              ${CATEGORIES.map((c) => `<option value="${c}">${c}</option>`).join('')}
            </select>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn" id="btn-tx-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Transaction</button>
          </div>
        </form>
      `,
      (root) => {
        root.querySelector('#btn-tx-cancel').onclick = closeModal;
        root.querySelector('#modal-tx-form').onsubmit = async (e) => {
          e.preventDefault();
          try {
            const amount_cents = parseMoneyInputToCents(root.querySelector('#tx-amt').value);
            if (!amount_cents || amount_cents <= 0) throw new Error('Enter a valid amount > $0.00');
            const res = await api.createTransaction({
              kind: root.querySelector('#tx-kind').value,
              posted_date: root.querySelector('#tx-date').value,
              description: root.querySelector('#tx-desc').value,
              amount_cents,
              category: root.querySelector('#tx-cat').value
            });
            appState.serverState = res.state;
            closeModal();
            render();
            showToast('Transaction logged.');
          } catch (err) {
            showToast(err.message, true);
          }
        };
      }
    );
  }

  // =========================================================
  // VIEW 5: GOALS & WHAT-IF SIMULATOR
  // =========================================================
  function renderWhatIfView(container, st) {
    const goals = st.snapshot.enrichedGoals || [];
    const comp = appState.whatIfComparison;
    const baseSnap = comp ? comp.baseline : st.snapshot;
    const simSnap = comp ? comp.simulated : null;

    container.innerHTML = `
      <div class="grid-2">
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">Savings Buckets &amp; Sinking Funds</h2>
              <p class="panel-desc">Dedicated paycheck set-asides reduce Safe-to-Spend so goals stay funded automatically.</p>
            </div>
          </div>

          <form id="form-add-goal" style="display:flex;flex-direction:column;gap:12px;margin-bottom:16px;padding-bottom:16px;border-bottom:1px solid var(--border);">
            <div class="form-grid-2">
              <div class="field">
                <label for="goal-name">Bucket Name</label>
                <input id="goal-name" class="input" type="text" placeholder="e.g. Emergency Fund or Travel" required />
              </div>
              <div class="field">
                <label for="goal-target">Target Amount</label>
                <div class="input-money-wrap">
                  <span class="input-money-prefix">$</span>
                  <input id="goal-target" class="input num" type="text" inputmode="decimal" placeholder="2500.00" required />
                </div>
              </div>
            </div>
            <div class="form-grid-3">
              <div class="field">
                <label for="goal-current">Saved Already</label>
                <div class="input-money-wrap">
                  <span class="input-money-prefix">$</span>
                  <input id="goal-current" class="input num" type="text" inputmode="decimal" placeholder="0.00" />
                </div>
              </div>
              <div class="field">
                <label for="goal-per-pay">Per-Paycheck Set-Aside</label>
                <div class="input-money-wrap">
                  <span class="input-money-prefix">$</span>
                  <input id="goal-per-pay" class="input num" type="text" inputmode="decimal" placeholder="100.00" />
                </div>
              </div>
              <div class="field">
                <label for="goal-date">Target Date (Optional)</label>
                <input id="goal-date" class="input" type="date" />
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="btn btn-primary btn-sm" id="btn-add-goal">+ Add Savings Bucket</button>
            </div>
          </form>

          ${
            goals.length === 0
              ? `<div class="empty-state">No savings buckets yet. Add a sinking fund above to reserve funds automatically each paycheck.</div>`
              : `<div style="display:flex;flex-direction:column;gap:12px;">
                   ${goals
                     .map(
                       (g) => `
                         <div style="border:1px solid var(--border);border-radius:var(--radius-md);padding:12px 14px;">
                           <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
                             <strong>${escapeHtml(g.name)}</strong>
                             <span class="num" style="font-size:13px;">${fmt(g.current_cents)} / ${fmt(g.target_cents)} (${g.progressPct}%)</span>
                           </div>
                           <div class="progress-track" style="margin-bottom:8px;">
                             <div class="progress-fill" style="width:${g.progressPct}%"></div>
                           </div>
                           <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px;color:var(--text-secondary);">
                             <span>Sets aside <strong class="num">${fmt(g.perPaycheckCents)}</strong>/paycheck</span>
                             <div style="display:flex;gap:6px;">
                               <button type="button" class="btn btn-sm" data-contrib-goal="${g.id}">+ $50</button>
                               <button type="button" class="btn btn-ghost btn-sm" data-del-goal="${g.id}">Remove</button>
                             </div>
                           </div>
                         </div>`
                     )
                     .join('')}
                 </div>`
          }
        </section>

        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">What-If Affordability Simulator</h2>
              <p class="panel-desc">Test hypothetical new bills, one-time purchases, or income changes against your 90-day cashflow before committing.</p>
            </div>
          </div>

          <form id="form-whatif" style="display:flex;flex-direction:column;gap:12px;margin-bottom:14px;">
            <div class="form-grid-2">
              <div class="field">
                <label for="whatif-kind">Scenario Type</label>
                <select id="whatif-kind" class="select">
                  <option value="expense_recurring">New Recurring Cost</option>
                  <option value="expense_once">One-Time Purchase</option>
                  <option value="income">Pay / Income Change (+)</option>
                </select>
              </div>
              <div class="field">
                <label for="whatif-name">Scenario Name</label>
                <input id="whatif-name" class="input" type="text" placeholder="e.g. New Car Payment" required />
              </div>
            </div>
            <div class="form-grid-3">
              <div class="field">
                <label for="whatif-amount">Amount</label>
                <div class="input-money-wrap">
                  <span class="input-money-prefix">$</span>
                  <input id="whatif-amount" class="input num" type="text" inputmode="decimal" placeholder="380.00" required />
                </div>
              </div>
              <div class="field" id="whatif-freq-wrap">
                <label for="whatif-frequency">Frequency</label>
                <select id="whatif-frequency" class="select">
                  ${FREQUENCY_OPTIONS.filter((f) => f.value !== 'custom').map(
                    (f) => `<option value="${f.value}" ${f.value === 'monthly' ? 'selected' : ''}>${f.label}</option>`
                  ).join('')}
                </select>
              </div>
              <div class="field">
                <label for="whatif-date">Start / Due Date</label>
                <input id="whatif-date" class="input" type="date" value="${escapeHtml(st.today)}" required />
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="btn btn-primary btn-sm" id="btn-whatif-add">Test Scenario</button>
            </div>
          </form>

          <div id="whatif-items-list" style="display:flex;flex-direction:column;gap:8px;">
            ${
              appState.whatIfItems.length === 0
                ? `<div class="empty-state">Add a hypothetical expense or raise above to compare its impact on your paycheck and 90-day balance.</div>`
                : appState.whatIfItems
                    .map(
                      (item, idx) => `
                        <div class="callout">
                          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                            <input type="checkbox" data-whatif-toggle="${idx}" ${item.enabled !== false ? 'checked' : ''} />
                            <span>
                              <strong>${escapeHtml(item.name)}</strong>
                              <span class="badge">${item.kind === 'income' ? 'Income +' : item.cost_type === 'once' ? 'One-Time' : escapeHtml(item.frequency)}</span>
                              <span class="num">${fmt(item.amount_cents)}</span>
                            </span>
                          </label>
                          <div style="display:flex;gap:6px;">
                            <button type="button" class="btn btn-sm" data-whatif-commit="${idx}">Commit to Plan</button>
                            <button type="button" class="btn btn-ghost btn-sm" data-whatif-remove="${idx}">Remove</button>
                          </div>
                        </div>`
                    )
                    .join('')
            }
          </div>
        </section>
      </div>

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">90-Day Baseline vs. What-If Runway</h2>
            <p class="panel-desc">
              ${
                simSnap
                  ? `Paycheck Safe-to-Spend: <strong class="num">${fmt(baseSnap.balancing.safeToSpendPerPaycheckCents)}</strong> → <strong class="num" style="color:var(--info);">${fmt(simSnap.balancing.safeToSpendPerPaycheckCents)}</strong> (${fmt(comp.deltas.safeToSpendPerPaycheckCents, { showPlus: true })}/paycheck) · 90-Day Ending Δ: <strong class="num">${fmt(comp.deltas.endingBalance90dCents, { showPlus: true })}</strong>`
                  : 'Solid line shows your current plan. Add a What-If scenario above to overlay the dashed simulated curve.'
              }
            </p>
          </div>
        </div>
        <div class="chart-container">
          <canvas id="whatif-runway-canvas"></canvas>
          <div id="whatif-runway-tooltip" class="chart-tooltip" hidden></div>
        </div>
      </section>
    `;

    renderRunwayChart({
      canvas: document.getElementById('whatif-runway-canvas'),
      tooltipEl: document.getElementById('whatif-runway-tooltip'),
      days: baseSnap.runwayDays,
      compareDays: simSnap ? simSnap.runwayDays : null,
      safetyBufferCents: baseSnap.balancing.safetyBufferCents,
      currency: getCurrency()
    });

    bindWhatIfEvents(container, st);
  }

  function bindWhatIfEvents(container, st) {
    document.getElementById('form-add-goal').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const target_cents = parseMoneyInputToCents(document.getElementById('goal-target').value);
        if (!target_cents || target_cents <= 0) throw new Error('Target amount must be > $0.00');
        const current_cents = parseMoneyInputToCents(document.getElementById('goal-current').value) || 0;
        const per_paycheck_cents = parseMoneyInputToCents(document.getElementById('goal-per-pay').value) || 0;
        const res = await api.createGoal({
          name: document.getElementById('goal-name').value,
          target_cents,
          current_cents,
          per_paycheck_cents,
          target_date: document.getElementById('goal-date').value || null
        });
        appState.serverState = res.state;
        render();
        showToast(`Created savings bucket "${res.goal.name}".`);
      } catch (err) {
        showToast(err.message, true);
      }
    };

    container.querySelectorAll('[data-contrib-goal]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const res = await api.contributeGoal(btn.dataset.contribGoal, '50.00');
          appState.serverState = res.state;
          render();
          showToast('Added $50.00 to savings bucket.');
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });

    container.querySelectorAll('[data-del-goal]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const res = await api.deleteGoal(btn.dataset.delGoal);
          appState.serverState = res.state;
          render();
          showToast('Savings bucket removed.');
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });

    const kindSel = document.getElementById('whatif-kind');
    const freqWrap = document.getElementById('whatif-freq-wrap');
    kindSel.onchange = () => {
      freqWrap.style.display = kindSel.value === 'expense_once' ? 'none' : '';
    };

    const runSimulation = async () => {
      if (appState.whatIfItems.length === 0) {
        appState.whatIfComparison = null;
        render();
        return;
      }
      try {
        appState.whatIfComparison = await api.runWhatIf(appState.whatIfItems);
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    };

    document.getElementById('form-whatif').onsubmit = async (e) => {
      e.preventDefault();
      const amount_cents = parseMoneyInputToCents(document.getElementById('whatif-amount').value);
      if (!amount_cents || amount_cents <= 0) {
        showToast('Enter a scenario amount > $0.00.', true);
        return;
      }
      const mode = kindSel.value;
      appState.whatIfItems.push({
        kind: mode === 'income' ? 'income' : 'cost',
        cost_type: mode === 'expense_once' ? 'once' : 'recurring',
        name: document.getElementById('whatif-name').value.trim(),
        amount_cents,
        frequency: mode === 'expense_once' ? 'once' : document.getElementById('whatif-frequency').value,
        date: document.getElementById('whatif-date').value || st.today,
        enabled: true
      });
      await runSimulation();
    };

    container.querySelectorAll('[data-whatif-toggle]').forEach((cb) => {
      cb.onchange = async () => {
        const idx = Number(cb.dataset.whatifToggle);
        if (appState.whatIfItems[idx]) {
          appState.whatIfItems[idx].enabled = cb.checked;
          await runSimulation();
        }
      };
    });

    container.querySelectorAll('[data-whatif-remove]').forEach((btn) => {
      btn.onclick = async () => {
        appState.whatIfItems.splice(Number(btn.dataset.whatifRemove), 1);
        await runSimulation();
      };
    });

    container.querySelectorAll('[data-whatif-commit]').forEach((btn) => {
      btn.onclick = async () => {
        const idx = Number(btn.dataset.whatifCommit);
        const item = appState.whatIfItems[idx];
        if (!item) return;
        try {
          let res;
          if (item.kind === 'income') {
            res = await api.createIncome({
              name: item.name,
              amount_cents: item.amount_cents,
              frequency: item.frequency,
              anchor_date: item.date
            });
          } else {
            res = await api.createCost({
              name: item.name,
              amount_cents: item.amount_cents,
              cost_type: item.cost_type,
              frequency: item.frequency,
              due_date: item.date,
              category: 'General',
              is_essential: 0
            });
          }
          appState.serverState = res.state;
          appState.whatIfItems.splice(idx, 1);
          await runSimulation();
          showToast(`Committed "${item.name}" to your live plan.`);
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });
  }

  // =========================================================
  // VIEW 6: DATA & SETTINGS
  // =========================================================
  function renderSettingsView(container, st) {
    const bufferCents = Number.parseInt(st.settings.safety_buffer_cents || '50000', 10) || 0;
    const cur = st.settings.currency || 'USD';

    container.innerHTML = `
      <div class="grid-2">
        <section class="panel">
          <h2 class="panel-title">Preferences &amp; Safety Threshold</h2>
          <p class="panel-desc" style="margin-bottom:14px;">Get alerted on Overview when your 90-day cashflow dips below your checking cushion.</p>
          <form id="form-settings" style="display:flex;flex-direction:column;gap:14px;">
            <div class="field">
              <label for="setting-safety-buffer">Low-Balance Safety Buffer</label>
              <div class="input-money-wrap">
                <span class="input-money-prefix">$</span>
                <input id="setting-safety-buffer" class="input num" type="text" inputmode="decimal" value="${centsToDecimalString(bufferCents)}" />
              </div>
            </div>
            <div class="field">
              <label for="setting-currency">Display Currency</label>
              <select id="setting-currency" class="select">
                ${['USD', 'CAD', 'EUR', 'GBP', 'AUD']
                  .map((code) => `<option value="${code}" ${cur === code ? 'selected' : ''}>${code}</option>`)
                  .join('')}
              </select>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="btn btn-primary" id="btn-save-settings">Save Preferences</button>
            </div>
          </form>
        </section>

        <section class="panel">
          <h2 class="panel-title">Local SQLite Storage &amp; Backups</h2>
          <p class="panel-desc" style="margin-bottom:12px;">All records stay strictly offline on this machine.</p>
          <div style="display:flex;flex-direction:column;gap:8px;font-size:13px;margin-bottom:16px;">
            <div><strong>Database file:</strong> <code class="mono" style="font-size:12px;">${escapeHtml(st.dbPath)}</code></div>
            <div><strong>Records:</strong> ${st.incomes.length} income stream(s), ${st.costs.length} cost(s), ${st.transactionStats.totalCount} transaction(s), ${st.goals.length} savings bucket(s)</div>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <a class="btn btn-sm" href="./api/export/backup.json" style="text-decoration:none;">Download JSON Backup</a>
            <input type="file" id="restore-file-input" accept=".json" hidden />
            <button type="button" class="btn btn-sm" id="btn-restore-backup">Restore JSON Backup...</button>
          </div>
        </section>
      </div>

      <section class="panel">
        <h2 class="panel-title">Workspace Setup &amp; Sample Controls</h2>
        <p class="panel-desc" style="margin-bottom:14px;">Re-run the guided pay &amp; cost flow anytime, explore with sample data, or start completely fresh.</p>
        <div style="display:flex;flex-wrap:wrap;gap:10px;">
          <button type="button" class="btn" id="btn-reopen-onboarding">Re-open Pay &amp; Cost Setup Wizard</button>
          <button type="button" class="btn" id="btn-load-demo">Load Demo Workspace</button>
          <button type="button" class="btn btn-danger" id="btn-reset-app">Reset to Fresh Onboarding</button>
        </div>
      </section>
    `;

    document.getElementById('form-settings').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const buffer = parseMoneyInputToCents(document.getElementById('setting-safety-buffer').value);
        if (buffer === null || buffer < 0) throw new Error('Safety buffer must be $0.00 or greater');
        const res = await api.updateSettings({
          safety_buffer_cents: String(buffer),
          currency: document.getElementById('setting-currency').value
        });
        appState.serverState = res.state;
        render();
        showToast('Preferences saved.');
      } catch (err) {
        showToast(err.message, true);
      }
    };

    const restoreInput = document.getElementById('restore-file-input');
    document.getElementById('btn-restore-backup').onclick = () => restoreInput.click();
    restoreInput.onchange = async () => {
      const file = restoreInput.files[0];
      if (!file) return;
      try {
        const payload = JSON.parse(await file.text());
        const res = await api.restoreBackup(payload);
        appState.serverState = res.state;
        syncDraftsFromState();
        render();
        showToast('Backup restored successfully.');
      } catch (err) {
        showToast(err.message, true);
      }
    };

    document.getElementById('btn-reopen-onboarding').onclick = () => {
      appState.wizardForced = true;
      appState.wizardStep = 1;
      syncDraftsFromState();
      render();
    };

    document.getElementById('btn-load-demo').onclick = async () => {
      try {
        const res = await api.loadDemo();
        appState.serverState = res.state;
        syncDraftsFromState();
        appState.activeView = 'overview';
        render();
        showToast('Demo workspace loaded.');
      } catch (err) {
        showToast(err.message, true);
      }
    };

    document.getElementById('btn-reset-app').onclick = () => {
      showConfirmModal({
        title: 'Reset All Local Finance Data?',
        message: 'This clears all paychecks, costs, transactions, and savings buckets in your local SQLite database and restarts Step 1 onboarding.',
        confirmLabel: 'Reset Everything',
        danger: true,
        onConfirm: async () => {
          try {
            const res = await api.resetAll();
            appState.serverState = res.state;
            appState.wizardForced = false;
            appState.wizardStep = 1;
            appState.whatIfItems = [];
            appState.whatIfComparison = null;
            appState.importPreview = null;
            appState.step1Draft = {
              name: 'Primary Paycheck',
              frequency: 'biweekly',
              amount: '',
              anchor_date: nextFridayFrom(res.state.today),
              starting_balance: '1850.00'
            };
            render();
            showToast('Workspace reset to fresh onboarding.');
          } catch (err) {
            showToast(err.message, true);
          }
        }
      });
    };
  }

  // =========================================================
  // COMMAND PALETTE
  // =========================================================
  function openCommandPalette() {
    const backdrop = document.getElementById('cmd-backdrop');
    const searchEl = document.getElementById('cmd-search');
    const listEl = document.getElementById('cmd-list');
    backdrop.hidden = false;
    searchEl.value = '';

    const actions = [
      { label: 'Go to Overview', hint: 'Dashboard & 90-day runway', run: () => { appState.activeView = 'overview'; render(); } },
      { label: 'Go to Pay & Income', hint: 'Edit paycheck & income streams', run: () => { appState.activeView = 'pay'; render(); } },
      { label: 'Go to Costs & Bills', hint: 'Manage recurring & one-time costs', run: () => { appState.activeView = 'costs'; render(); } },
      { label: 'Go to Transactions & Import', hint: 'Import CSV / OFX statements', run: () => { appState.activeView = 'import'; render(); } },
      { label: 'Go to Goals & What-If', hint: 'Sinking funds & affordability simulator', run: () => { appState.activeView = 'whatif'; render(); } },
      { label: 'Go to Data & Settings', hint: 'Backups, buffer, reset', run: () => { appState.activeView = 'settings'; render(); } },
      { label: 'Add One-Time or Recurring Cost', hint: 'Open cost editor modal', run: () => openCostModal(null) },
      { label: 'Toggle Light / Dark Theme', hint: 'Switch UI theme', run: toggleTheme }
    ];

    const renderCmds = () => {
      const q = searchEl.value.trim().toLowerCase();
      const hits = actions.filter((a) => !q || `${a.label} ${a.hint}`.toLowerCase().includes(q));
      listEl.innerHTML = hits
        .map(
          (a, i) => `
            <button type="button" class="cmd-item ${i === 0 ? 'is-active' : ''}" data-cmd-idx="${actions.indexOf(a)}">
              <span><strong>${escapeHtml(a.label)}</strong></span>
              <span style="font-size:12px;color:var(--text-muted);">${escapeHtml(a.hint)}</span>
            </button>`
        )
        .join('');
      listEl.querySelectorAll('[data-cmd-idx]').forEach((btn) => {
        btn.onclick = () => {
          backdrop.hidden = true;
          actions[Number(btn.dataset.cmdIdx)].run();
        };
      });
    };

    searchEl.oninput = renderCmds;
    searchEl.onkeydown = (e) => {
      if (e.key === 'Escape') {
        backdrop.hidden = true;
      } else if (e.key === 'Enter') {
        const first = listEl.querySelector('[data-cmd-idx]');
        if (first) first.click();
      }
    };
    renderCmds();
    setTimeout(() => searchEl.focus(), 10);
  }

  // =========================================================
  // MASTER RENDER & BOOTSTRAP
  // =========================================================
  function render() {
    if (!appState.serverState) return;
    if (isOnboardingActive()) {
      renderOnboarding();
    } else {
      renderWorkspace();
    }
  }

  async function bootstrap() {
    document.getElementById('btn-modal-close').onclick = closeModal;
    document.getElementById('modal-backdrop').onclick = (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    };
    document.getElementById('btn-cmd-close').onclick = () => {
      document.getElementById('cmd-backdrop').hidden = true;
    };
    document.getElementById('cmd-backdrop').onclick = (e) => {
      if (e.target.id === 'cmd-backdrop') document.getElementById('cmd-backdrop').hidden = true;
    };

    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!isOnboardingActive()) openCommandPalette();
      } else if (e.key === 'Escape') {
        closeModal();
        document.getElementById('cmd-backdrop').hidden = true;
      }
    });

    try {
      const savedTheme = localStorage.getItem('cadence_theme');
      if (savedTheme) applyTheme(savedTheme);
    } catch {
      // ignore
    }

    try {
      const state = await api.getState();
      appState.serverState = state;
      if (state.settings && state.settings.theme) {
        applyTheme(state.settings.theme);
      }
      syncDraftsFromState();
      render();
    } catch (err) {
      document.getElementById('app-root').innerHTML = `
        <div class="onboarding-container">
          <div class="panel">
            <h1>Unable to connect to Cadence SQLite backend</h1>
            <p style="color:var(--danger);">${escapeHtml(err.message)}</p>
          </div>
        </div>
      `;
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})(window);
