(function (global) {
  'use strict';

  function getThemeColors() {
    const cs = getComputedStyle(document.documentElement);
    const get = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
    return {
      textSecondary: get('--text-secondary', '#5b6472'),
      textPrimary: get('--text-primary', '#1a202c'),
      border: get('--border', '#e2dfd7'),
      grid: get('--chart-grid', '#ebe8e0'),
      baseline: get('--chart-baseline', '#157154'),
      baselineFill: get('--chart-baseline-fill', 'rgba(21,113,84,0.12)'),
      whatIf: get('--chart-whatif', '#1b76b8'),
      buffer: get('--chart-buffer', '#b7791f'),
      danger: get('--danger', '#c53030'),
      surface: get('--surface', '#ffffff')
    };
  }

  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderRunwayChart({
    canvas,
    tooltipEl,
    days = [],
    compareDays = null,
    safetyBufferCents = 0,
    currency = 'USD'
  }) {
    if (!canvas || !Array.isArray(days) || days.length === 0) return;

    const { formatCents, formatShortDate } = global.CadenceClient;
    let hoverIdx = -1;

    function draw() {
      const rect = canvas.parentElement.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(220, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const colors = getThemeColors();
      const pad = { top: 18, right: 18, bottom: 30, left: 68 };
      const plotW = Math.max(40, width - pad.left - pad.right);
      const plotH = Math.max(40, height - pad.top - pad.bottom);

      const allVals = days.map((d) => d.balanceCents);
      if (compareDays) {
        for (const d of compareDays) allVals.push(d.balanceCents);
      }
      if (safetyBufferCents > 0) allVals.push(safetyBufferCents);
      allVals.push(0);

      let minVal = Math.min(...allVals);
      let maxVal = Math.max(...allVals);
      if (minVal === maxVal) {
        minVal -= 50000;
        maxVal += 50000;
      }
      const span = maxVal - minVal;
      minVal -= Math.round(span * 0.08);
      maxVal += Math.round(span * 0.08);

      const xFor = (idx) => pad.left + (idx / Math.max(1, days.length - 1)) * plotW;
      const yFor = (val) => pad.top + ((maxVal - val) / Math.max(1, maxVal - minVal)) * plotH;

      // Horizontal grid lines & Y-axis labels
      const ticks = 4;
      ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let t = 0; t <= ticks; t++) {
        const v = minVal + ((maxVal - minVal) * t) / ticks;
        const y = yFor(v);
        ctx.strokeStyle = colors.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(width - pad.right, y);
        ctx.stroke();

        ctx.fillStyle = colors.textSecondary;
        const shortMoney =
          Math.abs(v) >= 100000
            ? `${v < 0 ? '-' : ''}$${(Math.abs(v) / 100000).toFixed(1)}k`
            : `${v < 0 ? '-' : ''}$${Math.round(Math.abs(v) / 100)}`;
        ctx.fillText(shortMoney, pad.left - 8, y);
      }

      // Zero line if visible inside chart
      if (minVal < 0 && maxVal > 0) {
        const zy = yFor(0);
        ctx.save();
        ctx.strokeStyle = colors.danger;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(pad.left, zy);
        ctx.lineTo(width - pad.right, zy);
        ctx.stroke();
        ctx.restore();
      }

      // Safety buffer threshold line
      if (safetyBufferCents > 0 && safetyBufferCents >= minVal && safetyBufferCents <= maxVal) {
        const by = yFor(safetyBufferCents);
        ctx.save();
        ctx.strokeStyle = colors.buffer;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(pad.left, by);
        ctx.lineTo(width - pad.right, by);
        ctx.stroke();
        ctx.fillStyle = colors.buffer;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText('Safety Buffer', pad.left + 6, by - 3);
        ctx.restore();
      }

      // Baseline area fill
      ctx.save();
      ctx.beginPath();
      days.forEach((d, idx) => {
        const x = xFor(idx);
        const y = yFor(d.balanceCents);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.lineTo(xFor(days.length - 1), pad.top + plotH);
      ctx.lineTo(xFor(0), pad.top + plotH);
      ctx.closePath();
      ctx.fillStyle = colors.baselineFill;
      ctx.fill();
      ctx.restore();

      // Baseline line
      ctx.save();
      ctx.strokeStyle = colors.baseline;
      ctx.lineWidth = 2.25;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      days.forEach((d, idx) => {
        const x = xFor(idx);
        const y = yFor(d.balanceCents);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();

      // Payday markers on baseline
      days.forEach((d, idx) => {
        const hasIncome = d.events && d.events.some((e) => e.type === 'income');
        if (hasIncome) {
          ctx.beginPath();
          ctx.arc(xFor(idx), yFor(d.balanceCents), 3.6, 0, Math.PI * 2);
          ctx.fillStyle = colors.baseline;
          ctx.fill();
          ctx.strokeStyle = colors.surface;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      });

      // Optional What-If comparison curve
      if (compareDays && compareDays.length === days.length) {
        ctx.save();
        ctx.strokeStyle = colors.whatIf;
        ctx.lineWidth = 2.25;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        compareDays.forEach((d, idx) => {
          const x = xFor(idx);
          const y = yFor(d.balanceCents);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      }

      // X-axis date ticks (every 15 days)
      ctx.fillStyle = colors.textSecondary;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let i = 0; i < days.length; i += 15) {
        ctx.fillText(formatShortDate(days[i].date), xFor(i), pad.top + plotH + 8);
      }

      // Hover crosshair
      if (hoverIdx >= 0 && hoverIdx < days.length) {
        const hx = xFor(hoverIdx);
        const hy = yFor(days[hoverIdx].balanceCents);

        ctx.save();
        ctx.strokeStyle = colors.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, pad.top);
        ctx.lineTo(hx, pad.top + plotH);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(hx, hy, 5, 0, Math.PI * 2);
        ctx.fillStyle = colors.baseline;
        ctx.fill();
        ctx.strokeStyle = colors.surface;
        ctx.lineWidth = 2;
        ctx.stroke();

        if (compareDays && compareDays[hoverIdx]) {
          ctx.beginPath();
          ctx.arc(hx, yFor(compareDays[hoverIdx].balanceCents), 5, 0, Math.PI * 2);
          ctx.fillStyle = colors.whatIf;
          ctx.fill();
          ctx.strokeStyle = colors.surface;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    function updateTooltip(clientX) {
      if (!tooltipEl) return;
      const rect = canvas.getBoundingClientRect();
      const padLeft = 68;
      const padRight = 18;
      const plotW = Math.max(40, rect.width - padLeft - padRight);
      const relX = clientX - rect.left - padLeft;
      const ratio = Math.max(0, Math.min(1, relX / plotW));
      const idx = Math.round(ratio * (days.length - 1));
      hoverIdx = idx;
      draw();

      const d = days[idx];
      const comp = compareDays && compareDays[idx];
      const eventsHtml =
        d.events && d.events.length > 0
          ? `<div style="margin-top:5px;padding-top:5px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:2px;">` +
            d.events
              .slice(0, 4)
              .map(
                (ev) =>
                  `<div style="display:flex;justify-content:space-between;gap:8px;"><span>${escapeHtml(ev.name)}</span><strong class="num">${
                    ev.type === 'income' ? '+' : '-'
                  }${formatCents(ev.amountCents, { currency })}</strong></div>`
              )
              .join('') +
            `</div>`
          : '';

      tooltipEl.hidden = false;
      tooltipEl.innerHTML = `
        <div style="font-weight:700;margin-bottom:2px;">${escapeHtml(formatShortDate(d.date))} <span style="color:var(--text-muted);font-weight:500;">(Day ${d.dayIndex})</span></div>
        <div style="display:flex;justify-content:space-between;gap:12px;">
          <span>${comp ? 'Baseline:' : 'Projected:'}</span>
          <strong class="num">${formatCents(d.balanceCents, { currency })}</strong>
        </div>
        ${
          comp
            ? `<div style="display:flex;justify-content:space-between;gap:12px;color:var(--info);">
                 <span>What-If:</span>
                 <strong class="num">${formatCents(comp.balanceCents, { currency })}</strong>
               </div>`
            : ''
        }
        ${eventsHtml}
      `;

      const leftPx = Math.min(rect.width - 210, Math.max(8, clientX - rect.left + 12));
      tooltipEl.style.left = `${leftPx}px`;
      tooltipEl.style.top = '12px';
    }

    canvas.onmousemove = (e) => updateTooltip(e.clientX);
    canvas.onmouseleave = () => {
      hoverIdx = -1;
      if (tooltipEl) tooltipEl.hidden = true;
      draw();
    };

    if (canvas._resizeObserver) {
      canvas._resizeObserver.disconnect();
    }
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => draw());
      ro.observe(canvas.parentElement);
      canvas._resizeObserver = ro;
    }

    draw();
  }

  global.CadenceCharts = {
    renderRunwayChart
  };
})(window);
