/* Executive Dashboard - all charts cross-filter the page */
(function () {
  'use strict';
  let DATA, ALL = [], F = filtersFromURL(), TODAY, DEVMAP = {}, attTab = 'overdue', ganttMode = 'active', scoreSort = { k: 'health', dir: 1 };
  const charts = {};
  const NAVY = '#13254D', NAVY2 = '#3A5BA8', ACC = '#F5A524', RED = '#D93F3F', GREEN = '#1E9E6A', GRAY = '#C9D1DE';
  const HEALTH_RANK = { 'Delayed': 0, 'At Risk': 1, 'On Hold': 2, 'Not Started': 3, 'On Track': 4, 'Completed': 5 };

  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 12;
  Chart.defaults.color = '#44526E';
  Chart.defaults.borderColor = '#EDF1F6';
  Chart.defaults.plugins.tooltip.backgroundColor = '#0C1A3A';
  Chart.defaults.plugins.tooltip.padding = 10;
  Chart.defaults.plugins.tooltip.cornerRadius = 8;
  Chart.defaults.plugins.tooltip.titleFont = { weight: '700' };
  Chart.defaults.animation.duration = 450;

  // centre label for doughnuts
  const centerText = {
    id: 'centerText',
    afterDraw(chart, args, opts) {
      if (!opts || !opts.text) return;
      const { ctx, chartArea: a } = chart; const x = (a.left + a.right) / 2, y = (a.top + a.bottom) / 2;
      ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0E1A33'; ctx.font = `800 28px ${Chart.defaults.font.family}`; ctx.fillText(opts.text, x, y - 8);
      ctx.fillStyle = '#8592AB'; ctx.font = `700 10.5px ${Chart.defaults.font.family}`; ctx.fillText((opts.sub || '').toUpperCase(), x, y + 15);
      ctx.restore();
    }
  };
  // value labels on bars
  const barValues = {
    id: 'barValues',
    afterDatasetsDraw(chart, args, opts) {
      if (!opts || !opts.enabled) return;
      const { ctx } = chart; ctx.save(); ctx.font = `700 11px ${Chart.defaults.font.family}`; ctx.fillStyle = '#44526E';
      const horiz = chart.options.indexAxis === 'y';
      const last = chart.data.datasets.length - 1;
      chart.data.datasets.forEach((ds, di) => {
        if (opts.stackTotal && di !== last) return;
        chart.getDatasetMeta(di).data.forEach((bar, i) => {
          let v = ds.data[i];
          if (opts.stackTotal) v = chart.data.datasets.reduce((s, d, k) => s + (chart.isDatasetVisible(k) && d.type !== 'line' ? (d.data[i] || 0) : 0), 0);
          if (!v || ds.type === 'line') return;
          if (horiz) { ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(v, bar.x + 6, bar.y); }
          else { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(v, bar.x, bar.y - 4); }
        });
      });
      ctx.restore();
    }
  };
  Chart.register(centerText, barValues);

  function chart(id, cfg) {
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(document.getElementById(id), cfg);
    return charts[id];
  }
  const pointer = (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; };

  // ------------------------------------------------------------ load
  async function load() {
    const r = await fetch('/api/portfolio', { credentials: 'same-origin' });
    if (r.status === 401) { location.href = '/login'; return; }
    DATA = await r.json();
    TODAY = parseD(DATA.today);
    ALL = enrich(DATA.projects, DATA.today);
    DEVMAP = devDisplayMap(ALL);
    $('#asOf').textContent = 'as of ' + fmtDL(DATA.today);
    fillFilters();
    render();
  }

  function fillFilters() {
    const set = (sel, vals, lbl) => { const el = $(sel); el.innerHTML = `<option value="">${lbl}</option>` + vals.map(v => `<option value="${esc(v.value ?? v)}">${esc(v.label ?? v)}</option>`).join(''); };
    set('#fProject', ALL.slice().sort((a, b) => a.name.localeCompare(b.name)).map(p => ({ value: p.id, label: p.name })), `All projects (${ALL.length})`);
    set('#fLocation', Array.from(new Set(ALL.map(p => p.location).filter(Boolean))).sort(), 'All locations');
    set('#fDeveloper', Object.values(DEVMAP).sort((a, b) => a.localeCompare(b)), 'All developers');
    const co = {}; ALL.forEach(p => splitPeople(p.coordinator).forEach(c => co[devKey(c)] = co[devKey(c)] || c));
    set('#fCoordinator', Object.values(co).sort(), 'All coordinators');
    set('#fSolution', Array.from(new Set(ALL.map(p => p.solution_type).filter(Boolean))).sort(), 'Agent / App type');
  }

  const CTRL = { project: '#fProject', location: '#fLocation', developer: '#fDeveloper', coordinator: '#fCoordinator', solution: '#fSolution', pstatus: '#fPstatus' };
  Object.entries(CTRL).forEach(([k, s]) => $(s).addEventListener('change', e => setF(k, e.target.value)));
  $('#segCategory').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setF('category', b.dataset.v); });
  $('#btnReset').addEventListener('click', () => { F = {}; render(); });
  $('#chips').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) setF(b.dataset.k, ''); });

  function setF(k, v) { F[k] = (F[k] === v && v !== '') ? '' : v; render(); }

  function syncControls(base) {
    Object.entries(CTRL).forEach(([k, s]) => { const el = $(s); el.value = F[k] || ''; if (F[k] && el.value !== F[k]) { el.insertAdjacentHTML('beforeend', `<option>${esc(F[k])}</option>`); el.value = F[k]; } el.classList.toggle('has-value', !!F[k]); });
    const c = k => applyFilters(ALL, Object.assign({}, F, { category: k })).length;
    $('#segCategory').innerHTML = [['', 'All'], ['GEN AI', 'GEN AI'], ['CV', 'CV']].map(([v, l]) => `<button data-v="${v}" class="${(F.category || '') === v ? 'on' : ''}">${l}<span class="cnt">${c(v)}</span></button>`).join('');
    const label = (k, v) => k === 'project' ? (ALL.find(p => String(p.id) === String(v)) || {}).name : k === 'overdue' ? 'Yes' : k === 'month' ? monthLabel(v) : v;
    const active = Object.entries(F).filter(([k, v]) => v);
    $('#chips').innerHTML = active.length ? `<span class="fb-label">Active</span>` + active.map(([k, v]) => `<span class="chip"><span class="k">${esc(FILTER_LABELS[k] || k)}:</span> ${esc(label(k, v))}<button data-k="${k}" title="Remove"><i class="material-icons mi-sm">close</i></button></span>`).join('') : '';
    $('#chips').style.display = active.length ? '' : 'none';
    $('#openTracker').href = '/tracker' + filtersToQuery(F);
    history.replaceState(null, '', location.pathname + filtersToQuery(F));
  }

  const monthLabel = ym => { const [y, m] = ym.split('-'); return `${MONTHS[+m - 1]} ${y.slice(2)}`; };

  // ------------------------------------------------------------ render all
  function render() {
    const list = applyFilters(ALL, F);
    syncControls();
    const tasks = list.flatMap(p => p._tasks);
    renderNarrative(list, tasks);
    renderKPIs(list, tasks);
    renderHealth(list);
    renderPStatus(list);
    renderTStatus(tasks);
    renderTrend(tasks);
    renderCategory(list);
    renderDev(tasks);
    renderAttention(tasks);
    renderLocation(list);
    renderType(list);
    renderGantt(list);
    renderScore(list);
  }

  const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
  const countBy = (arr, fn) => arr.reduce((m, x) => { const k = fn(x); m[k] = (m[k] || 0) + 1; return m; }, {});

  // ------------------------------------------------------------ narrative
  function renderNarrative(list, tasks) {
    const n = list.length, cat = countBy(list, p => p.category);
    const done = tasks.filter(t => t.status === 'Completed').length;
    const h = countBy(list, p => p._health);
    const over = tasks.filter(t => t._overdue);
    const soon = tasks.filter(t => !t._overdue && t.status !== 'Completed' && t.status !== 'On Hold' && t._daysLeft !== null && t._daysLeft >= 0 && t._daysLeft <= 14);
    const byProj = countBy(over, t => t._project.name); const worst = Object.entries(byProj).sort((a, b) => b[1] - a[1])[0];
    const open = tasks.filter(t => t.status !== 'Completed');
    const devOpen = {}; open.forEach(t => t._devs.forEach(d => devOpen[d] = (devOpen[d] || 0) + 1));
    const busiest = Object.entries(devOpen).sort((a, b) => b[1] - a[1])[0];
    const inflight = list.filter(p => !['Completed', 'Not Started', 'On Hold'].includes(p.status)).length;
    const scope = F.category ? `${F.category} portfolio` : 'portfolio';
    if (!n) { $('#narrative').innerHTML = 'No projects match the current filters.'; return; }
    $('#heroTitle').textContent = Object.values(F).some(Boolean) ? 'Filtered Portfolio View' : 'AICoE Project Portfolio';
    $('#narrative').innerHTML =
      `The ${scope} holds <b>${n} project${n > 1 ? 's' : ''}</b>${!F.category ? ` (<b>${cat['GEN AI'] || 0}</b> GEN AI · <b>${cat['CV'] || 0}</b> CV)` : ''} with <b>${tasks.length} tasks</b>; <b>${inflight}</b> are in flight and <b class="good">${list.filter(p => p.status === 'Completed').length} completed</b>. ` +
      `Task completion stands at <b class="${pct(done, tasks.length) >= 60 ? 'good' : 'warn'}">${pct(done, tasks.length)}%</b>. ` +
      (h['Delayed'] ? `<b class="bad">${h['Delayed']} project${h['Delayed'] > 1 ? 's are' : ' is'} delayed</b>` : '<b class="good">No projects are delayed</b>') +
      (h['At Risk'] ? ` and <b class="warn">${h['At Risk']} at risk</b>` : '') + '. ' +
      (over.length ? `<b class="bad">${over.length} task${over.length > 1 ? 's are' : ' is'} overdue</b>${worst ? ` — most in <b>${esc(worst[0])}</b> (${worst[1]})` : ''}. ` : '') +
      (soon.length ? `<b>${soon.length}</b> task${soon.length > 1 ? 's are' : ' is'} due in the next 14 days. ` : '') +
      (busiest ? `Highest open load: <b>${esc(DEVMAP[busiest[0]] || busiest[0])}</b> with ${busiest[1]} open task${busiest[1] > 1 ? 's' : ''}.` : '');
  }

  // ------------------------------------------------------------ KPIs
  function renderKPIs(list, tasks) {
    const cat = countBy(list, p => p.category);
    const done = tasks.filter(t => t.status === 'Completed').length;
    const over = tasks.filter(t => t._overdue);
    const overProj = new Set(over.map(t => t._project.id)).size;
    const soon = tasks.filter(t => !t._overdue && !['Completed', 'On Hold'].includes(t.status) && t._daysLeft !== null && t._daysLeft >= 0 && t._daysLeft <= 14).length;
    const blocked = tasks.filter(t => t.status === 'Awaiting' || t.status === 'On Hold').length;
    const inflight = list.filter(p => !['Completed', 'Not Started', 'On Hold'].includes(p.status)).length;
    const pDone = list.filter(p => p.status === 'Completed').length;
    const team = new Set(tasks.filter(t => t.status !== 'Completed').flatMap(t => t._devs)).size;
    const n = list.length || 1;
    const k = (o) => `<div class="kpi ${o.cls || ''}" data-k="${o.key || ''}" data-v="${esc(o.val || '')}" title="${esc(o.tip || '')}">
      <div class="top"><span class="lbl">${o.lbl}</span><span class="ic" style="background:${o.bg};color:${o.fg}"><i class="material-icons mi-sm">${o.icon}</i></span></div>
      <div class="val">${o.v}</div><div class="foot">${o.foot || ''}</div>${o.bar || ''}</div>`;
    $('#kpis').innerHTML = [
      k({ lbl: 'Projects', icon: 'folder_special', bg: '#E4EAF6', fg: NAVY, v: list.length, cls: 'accent', foot: `<span class="dot" style="background:var(--cat-genai)"></span>${cat['GEN AI'] || 0} GEN AI <span class="dot" style="background:var(--cat-cv);margin-left:6px"></span>${cat['CV'] || 0} CV`,
        bar: `<div class="bar"><i style="width:${pct(cat['GEN AI'] || 0, n)}%;background:var(--cat-genai)"></i><i style="width:${pct(cat['CV'] || 0, n)}%;background:var(--cat-cv)"></i></div>`, tip: 'Click to reset category', key: 'category', val: '' }),
      k({ lbl: 'In Flight', icon: 'rocket_launch', bg: '#E6EEFC', fg: '#2457C5', v: inflight, foot: `${pct(inflight, n)}% of portfolio`, key: 'pstatus', val: 'Work in Progress', tip: 'Filter: Work in Progress' }),
      k({ lbl: 'Completed', icon: 'verified', bg: '#E3F5EC', fg: GREEN, v: pDone, foot: `${pct(pDone, n)}% of projects delivered`, bar: `<div class="bar"><i style="width:${pct(pDone, n)}%;background:${GREEN}"></i></div>`, key: 'pstatus', val: 'Completed', tip: 'Filter: Completed projects' }),
      k({ lbl: 'Task Completion', icon: 'donut_large', bg: '#E4EAF6', fg: NAVY, v: `${pct(done, tasks.length)}<small>%</small>`, foot: `${done} of ${tasks.length} tasks done`, bar: `<div class="bar"><i style="width:${pct(done, tasks.length)}%;background:linear-gradient(90deg,${NAVY},${NAVY2})"></i></div>`, key: 'tstatus', val: 'Completed', tip: 'Filter: completed tasks' }),
      k({ lbl: 'Overdue Tasks', icon: 'alarm', bg: '#FDECEC', fg: RED, v: over.length, cls: over.length ? 'alert' : '', foot: `across ${overProj} project${overProj === 1 ? '' : 's'}`, key: 'overdue', val: '1', tip: 'Filter: overdue tasks' }),
      k({ lbl: 'Due ≤ 14 Days', icon: 'schedule', bg: '#FFF5DF', fg: '#A86F00', v: soon, foot: 'upcoming deliveries', key: 'att', val: 'soon', tip: 'Show in Attention panel' }),
      k({ lbl: 'Blocked', icon: 'block', bg: '#FDEFE4', fg: '#C9631C', v: blocked, foot: 'awaiting / on hold tasks', key: 'att', val: 'blocked', tip: 'Show in Attention panel' }),
      k({ lbl: 'Active Team', icon: 'groups', bg: '#ECECFB', fg: '#4848C0', v: team, foot: 'people with open tasks', key: 'scroll', val: 'devBox', tip: 'Jump to Team Workload' }),
    ].join('');
  }
  $('#kpis').addEventListener('click', e => {
    const c = e.target.closest('.kpi'); if (!c) return;
    const k = c.dataset.k, v = c.dataset.v;
    if (k === 'att') { attTab = v; $$('#attTabs .tab').forEach(t => t.classList.toggle('on', t.dataset.t === v)); renderAttention(applyFilters(ALL, F).flatMap(p => p._tasks)); $('#attList').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (k === 'scroll') { $('#' + v).scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (k) setF(k, v);
  });

  // ------------------------------------------------------------ charts
  function legend(el, labels, values, colors, key, current) {
    $(el).innerHTML = labels.map((l, i) => `<span class="li ${current && current !== l ? 'dim' : ''}" data-v="${esc(l)}"><span class="dot" style="background:${colors[i]}"></span>${esc(l)} <b>${values[i]}</b></span>`).join('');
    $(el).onclick = e => { const li = e.target.closest('.li'); if (li) setF(key, li.dataset.v); };
  }

  function renderHealth(list) {
    const c = countBy(list, p => p._health);
    const labels = HEALTH.filter(h => c[h]);
    const vals = labels.map(h => c[h]), cols = labels.map(h => HEALTH_COLORS[h]);
    const onTrack = (c['On Track'] || 0) + (c['Completed'] || 0);
    chart('chHealth', { type: 'doughnut', data: { labels, datasets: [{ data: vals, backgroundColor: cols, borderWidth: 3, borderColor: '#fff', hoverOffset: 8 }] },
      options: { maintainAspectRatio: false, cutout: '70%', plugins: { legend: { display: false }, centerText: { text: pct(onTrack, list.length) + '%', sub: 'healthy' } },
        onClick: (e, els) => els.length && setF('health', labels[els[0].index]), onHover: pointer } });
    legend('#lgHealth', labels, vals, cols, 'health', F.health);
  }

  function renderPStatus(list) {
    const st = DATA.lists.statuses; const c = countBy(list, p => p.status);
    chart('chPStatus', { type: 'bar', data: { labels: st, datasets: [{ data: st.map(s => c[s] || 0), backgroundColor: st.map(s => F.pstatus && F.pstatus !== s ? STATUS_COLORS[s] + '44' : STATUS_COLORS[s]), borderRadius: 6, barThickness: 18 }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, layout: { padding: { right: 24 } }, plugins: { legend: { display: false }, barValues: { enabled: true } },
        scales: { x: { display: false, grid: { display: false } }, y: { grid: { display: false }, ticks: { font: { weight: '600' } } } },
        onClick: (e, els) => els.length && setF('pstatus', st[els[0].index]), onHover: pointer } });
  }

  function renderTStatus(tasks) {
    const st = DATA.lists.statuses.filter(s => tasks.some(t => t.status === s)); const c = countBy(tasks, t => t.status);
    const vals = st.map(s => c[s]), cols = st.map(s => STATUS_COLORS[s]);
    chart('chTStatus', { type: 'doughnut', data: { labels: st, datasets: [{ data: vals, backgroundColor: cols, borderWidth: 3, borderColor: '#fff', hoverOffset: 8 }] },
      options: { maintainAspectRatio: false, cutout: '70%', plugins: { legend: { display: false }, centerText: { text: String(tasks.length), sub: 'tasks' } },
        onClick: (e, els) => els.length && setF('tstatus', st[els[0].index]), onHover: pointer } });
    legend('#lgTStatus', st, vals, cols, 'tstatus', F.tstatus);
  }

  function renderTrend(tasks) {
    // months: from 6 months back to 4 months ahead, widened to the data if it is narrower
    const months = [];
    const start = new Date(TODAY.getFullYear(), TODAY.getMonth() - 6, 1), end = new Date(TODAY.getFullYear(), TODAY.getMonth() + 4, 1);
    for (let d = new Date(start); d <= end; d.setMonth(d.getMonth() + 1)) months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    const z = () => months.map(() => 0); const done = z(), open = z(), over = z();
    tasks.forEach(t => { const i = months.indexOf((t.end_date || '').slice(0, 7)); if (i < 0) return; if (t.status === 'Completed') done[i]++; else if (t._overdue) over[i]++; else open[i]++; });
    // trim empty months at the edges (always keep the current month)
    const curKey = `${TODAY.getFullYear()}-${String(TODAY.getMonth() + 1).padStart(2, '0')}`;
    const has = i => done[i] + open[i] + over[i] > 0 || months[i] === curKey;
    let a = 0, b = months.length - 1; while (a < b && !has(a)) a++; while (b > a && !has(b)) b--;
    [months, done, open, over].forEach(arr => { arr.splice(b + 1); arr.splice(0, a); });
    let cd = 0, ct = 0; const rate = months.map((m, i) => { cd += done[i]; ct += done[i] + open[i] + over[i]; return ct ? Math.round(100 * cd / ct) : null; });
    const curIdx = months.indexOf(`${TODAY.getFullYear()}-${String(TODAY.getMonth() + 1).padStart(2, '0')}`);
    const noDate = tasks.filter(t => !t.end_date).length;
    chart('chTrend', { data: { labels: months.map(monthLabel), datasets: [
        { type: 'bar', label: 'Completed', data: done, backgroundColor: GREEN, borderRadius: 4, stack: 's', maxBarThickness: 38 },
        { type: 'bar', label: 'Open', data: open, backgroundColor: NAVY2, borderRadius: 4, stack: 's', maxBarThickness: 38 },
        { type: 'bar', label: 'Overdue', data: over, backgroundColor: RED, borderRadius: 4, stack: 's', maxBarThickness: 38 },
        { type: 'line', label: 'Cumulative completion %', data: rate, yAxisID: 'y1', borderColor: ACC, backgroundColor: ACC, tension: .35, pointRadius: 3, pointHoverRadius: 6, borderWidth: 2.5, spanGaps: true }] },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8 } }, barValues: { enabled: true, stackTotal: true },
          tooltip: { callbacks: { afterTitle: items => items[0].dataIndex === curIdx ? '(current month)' : '', footer: () => noDate ? `${noDate} task(s) without end date not shown` : '' } } },
        scales: { x: { stacked: true, grid: { display: false }, ticks: { color: c => c.index === curIdx ? '#D98A0A' : '#44526E', font: c => ({ weight: c.index === curIdx ? '800' : '500' }) } },
          y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: 'Tasks' } },
          y1: { position: 'right', min: 0, max: 100, grid: { display: false }, ticks: { callback: v => v + '%' } } },
        onClick: (e, els) => els.length && setF('month', months[els[0].index]), onHover: pointer } });
  }

  function renderCategory(list) {
    const cats = ['GEN AI', 'CV'];
    const hs = HEALTH.filter(h => list.some(p => p._health === h));
    chart('chCategory', { type: 'bar', data: { labels: cats, datasets: hs.map(h => ({ label: h, data: cats.map(c => list.filter(p => p.category === c && p._health === h).length), backgroundColor: HEALTH_COLORS[h], borderRadius: 4, maxBarThickness: 64 })) },
      options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8 } }, barValues: { enabled: true, stackTotal: true } },
        scales: { x: { stacked: true, grid: { display: false }, ticks: { font: { weight: '700', size: 13 } } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grace: '8%' } },
        onClick: (e, els) => { if (!els.length) return; const el = els[0]; F.category = cats[el.index]; setF('health', hs[el.datasetIndex]); }, onHover: pointer } });
  }

  function renderDev(tasks) {
    const m = {};
    tasks.forEach(t => t._devs.forEach(d => { const o = m[d] = m[d] || { open: 0, over: 0, done: 0 }; if (t.status === 'Completed') o.done++; else if (t._overdue) o.over++; else o.open++; }));
    const rows = Object.entries(m).sort((a, b) => (b[1].open + b[1].over) - (a[1].open + a[1].over) || b[1].done - a[1].done).slice(0, 20);
    const labels = rows.map(r => DEVMAP[r[0]] || r[0]);
    $('#devBox').style.height = Math.max(240, rows.length * 26 + 60) + 'px';
    chart('chDev', { type: 'bar', data: { labels, datasets: [
        { label: 'Open', data: rows.map(r => r[1].open), backgroundColor: NAVY2, borderRadius: 3 },
        { label: 'Overdue', data: rows.map(r => r[1].over), backgroundColor: RED, borderRadius: 3 },
        { label: 'Completed', data: rows.map(r => r[1].done), backgroundColor: '#9FD9BF', borderRadius: 3 }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, layout: { padding: { right: 26 } }, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8 } }, barValues: { enabled: true, stackTotal: true } },
        scales: { x: { stacked: true, beginAtZero: true, ticks: { precision: 0 } }, y: { stacked: true, grid: { display: false }, ticks: { font: { weight: '600' } } } },
        onClick: (e, els) => els.length && setF('developer', labels[els[0].index]), onHover: pointer } });
  }

  function renderLocation(list) {
    const c = countBy(list, p => p.location || 'Not set');
    const labels = Object.keys(c).sort((a, b) => c[b] - c[a]);
    chart('chLoc', { type: 'bar', data: { labels, datasets: [
        { label: 'Active', data: labels.map(l => list.filter(p => (p.location || 'Not set') === l && p.status !== 'Completed').length), backgroundColor: NAVY, borderRadius: 5, maxBarThickness: 46 },
        { label: 'Completed', data: labels.map(l => list.filter(p => (p.location || 'Not set') === l && p.status === 'Completed').length), backgroundColor: ACC, borderRadius: 5, maxBarThickness: 46 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8 } }, barValues: { enabled: true, stackTotal: true } },
        scales: { x: { stacked: true, grid: { display: false }, ticks: { font: { weight: '700' } } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grace: '10%' } },
        onClick: (e, els) => { if (els.length && labels[els[0].index] !== 'Not set') setF('location', labels[els[0].index]); }, onHover: pointer } });
  }

  function renderType(list) {
    const c = countBy(list, p => p.solution_type || 'Not set');
    const labels = Object.keys(c).sort((a, b) => c[b] - c[a]);
    const palette = [NAVY, NAVY2, ACC, '#0E9F9A', '#8B5CF6', GRAY, '#E8833A'];
    chart('chType', { type: 'bar', data: { labels, datasets: [{ data: labels.map(l => c[l]), backgroundColor: labels.map((l, i) => F.solution && F.solution !== l ? palette[i % 7] + '44' : palette[i % 7]), borderRadius: 6, barThickness: 22 }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, layout: { padding: { right: 26 } }, plugins: { legend: { display: false }, barValues: { enabled: true } },
        scales: { x: { display: false }, y: { grid: { display: false }, ticks: { font: { weight: '600' } } } },
        onClick: (e, els) => { if (els.length && labels[els[0].index] !== 'Not set') setF('solution', labels[els[0].index]); }, onHover: pointer } });
  }

  // ------------------------------------------------------------ attention
  $('#attTabs').addEventListener('click', e => { const t = e.target.closest('.tab'); if (!t) return; attTab = t.dataset.t; $$('#attTabs .tab').forEach(x => x.classList.toggle('on', x === t)); renderAttention(applyFilters(ALL, F).flatMap(p => p._tasks)); });
  function renderAttention(tasks) {
    const over = tasks.filter(t => t._overdue).sort((a, b) => a._daysLeft - b._daysLeft);
    const soon = tasks.filter(t => !t._overdue && !['Completed', 'On Hold'].includes(t.status) && t._daysLeft !== null && t._daysLeft >= 0 && t._daysLeft <= 14).sort((a, b) => a._daysLeft - b._daysLeft);
    const blk = tasks.filter(t => t.status === 'Awaiting' || t.status === 'On Hold');
    $('#nOver').textContent = over.length; $('#nSoon').textContent = soon.length; $('#nBlk').textContent = blk.length;
    const list = { overdue: over, soon, blocked: blk }[attTab];
    const d = t => attTab === 'overdue' ? `<div class="d late">${-t._daysLeft}d late</div>` : attTab === 'soon' ? `<div class="d soon">${t._daysLeft === 0 ? 'Today' : t._daysLeft + 'd left'}</div>` : `<div class="d blk">${esc(t.status)}</div>`;
    $('#attList').innerHTML = list.length ? list.map(t => `<div class="att" data-pid="${t._project.id}">
        <div class="t" title="${esc(t.name)}">${esc(t.name)}</div>${d(t)}
        <div class="p">${catBadge(t._project.category)} ${esc(t._project.name)}</div><div class="p" style="justify-content:flex-end">${t._devs.length ? avatar(DEVMAP[t._devs[0]] || t._devs[0], 'xs') + ' ' + esc(DEVMAP[t._devs[0]] || t._devs[0]) + (t._devs.length > 1 ? ` +${t._devs.length - 1}` : '') : '<span class="muted">Unassigned</span>'}</div>
      </div>`).join('') : `<div class="empty"><i class="material-icons">task_alt</i>Nothing here – good news.</div>`;
  }
  $('#attList').addEventListener('click', e => { const a = e.target.closest('.att'); if (a) location.href = `/tracker?project=${a.dataset.pid}&open=${a.dataset.pid}`; });

  // ------------------------------------------------------------ gantt
  $('#ganttMode').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; ganttMode = b.dataset.m; $$('#ganttMode button').forEach(x => x.classList.toggle('on', x === b)); renderGantt(applyFilters(ALL, F)); });
  function renderGantt(list) {
    let rows = list.filter(p => p.start_date || p.end_date);
    if (ganttMode === 'active') rows = rows.filter(p => p.status !== 'Completed');
    rows.sort((a, b) => (a.start_date || a.end_date).localeCompare(b.start_date || b.end_date));
    const hint = list.length - list.filter(p => p.start_date || p.end_date).length;
    $('#ganttHint').textContent = `${rows.length} project(s)` + (hint ? ` · ${hint} without dates not shown` : '');
    $('#gLegend').innerHTML = ['On Track', 'At Risk', 'Delayed', 'On Hold', 'Not Started', 'Completed'].map(h => `<span class="flex" style="gap:5px"><span class="dot" style="background:${HEALTH_COLORS[h]}"></span>${h}</span>`).join('');
    if (!rows.length) { $('#gantt').innerHTML = '<div class="empty"><i class="material-icons">view_timeline</i>No dated projects in this view.</div>'; return; }
    let min = Math.min(...rows.map(p => parseD(p.start_date || p.end_date)));
    let max = Math.max(...rows.map(p => parseD(p.end_date || p.start_date)), +TODAY);
    min = Math.min(min, +TODAY);
    const s = new Date(min); s.setDate(1); const e = new Date(max); e.setMonth(e.getMonth() + 1, 1);
    const span = e - s; const X = d => Math.max(0, Math.min(100, (d - s) / span * 100));
    const months = []; for (let d = new Date(s); d < e; d.setMonth(d.getMonth() + 1)) months.push(new Date(d));
    const grid = months.map(m => `<div class="g-grid" style="left:${X(m)}%"></div>`).join('');
    const today = `<div class="g-today" style="left:${X(TODAY)}%"></div>`;
    const todayLine = `<div class="g-today nolbl" style="left:${X(TODAY)}%"></div>`;
    const head = `<div class="g-head"><div class="g-lbl">Project</div><div class="g-months">${months.map(m => `<div class="g-month" style="left:${X(m)}%">${MONTHS[m.getMonth()]} ${String(m.getFullYear()).slice(2)}</div>`).join('')}${today}</div></div>`;
    const body = rows.map(p => {
      const a = parseD(p.start_date || p.end_date), b = parseD(p.end_date || p.start_date); const b2 = new Date(b); b2.setDate(b2.getDate() + 1);
      const l = X(a), w = Math.max(.6, X(b2) - l);
      return `<div class="g-row" data-pid="${p.id}" title="${esc(p.name)} · ${fmtD(p.start_date)} → ${fmtD(p.end_date)} · ${p._progress}% · ${p._health}">
        <div class="g-name"><span class="dot" style="background:${p.category === 'CV' ? 'var(--cat-cv)' : 'var(--cat-genai)'}"></span>${esc(p.name)}</div>
        <div class="g-track">${grid}${todayLine}<div class="g-bar" style="left:${l}%;width:${w}%;background:${HEALTH_COLORS[p._health]}"><i style="width:${p._progress}%"></i>${w > 7 ? `<span>${p._progress}%</span>` : ''}</div></div></div>`;
    }).join('');
    $('#gantt').innerHTML = head + body;
  }
  $('#gantt').addEventListener('click', e => { const r = e.target.closest('.g-row'); if (r) location.href = `/tracker?project=${r.dataset.pid}&open=${r.dataset.pid}`; });

  // ------------------------------------------------------------ scorecard
  const COLS = [['name', 'Project'], ['category', 'Cat'], ['coordinator', 'Coordinator'], ['status', 'Status'], ['health', 'Health'], ['progress', 'Progress'], ['tasks', 'Tasks'], ['overdue', 'Overdue'], ['end', 'End date'], ['days', 'Days left']];
  const SK = { name: p => p.name.toLowerCase(), category: p => p.category, coordinator: p => (p.coordinator || '~').toLowerCase(), status: p => DATA.lists.statuses.indexOf(p.status), health: p => HEALTH_RANK[p._health] * 1000 - p._overdueTasks,
    progress: p => p._progress, tasks: p => p._total, overdue: p => -p._overdueTasks, end: p => p.end_date || '9999', days: p => p._daysLeft === null ? 99999 : p._daysLeft };
  $('#scoreQ').addEventListener('input', () => renderScore(applyFilters(ALL, F)));
  $('#scoreTbl').addEventListener('click', e => {
    const th = e.target.closest('th[data-k]'); if (th) { scoreSort = { k: th.dataset.k, dir: scoreSort.k === th.dataset.k ? -scoreSort.dir : 1 }; renderScore(applyFilters(ALL, F)); return; }
    const tr = e.target.closest('tr[data-pid]'); if (tr) location.href = `/tracker?project=${tr.dataset.pid}&open=${tr.dataset.pid}`;
  });
  function renderScore(list) {
    const q = $('#scoreQ').value.toLowerCase().trim();
    let rows = list.filter(p => !q || p.name.toLowerCase().includes(q));
    const f = SK[scoreSort.k]; rows.sort((a, b) => { const x = f(a), y = f(b); return (x > y ? 1 : x < y ? -1 : 0) * scoreSort.dir; });
    $('#scoreHint').textContent = `${rows.length} project(s) · click a row to open it in the tracker`;
    const th = COLS.map(([k, l]) => `<th class="sortable" data-k="${k}">${l} ${scoreSort.k === k ? `<i class="material-icons">${scoreSort.dir > 0 ? 'arrow_upward' : 'arrow_downward'}</i>` : ''}</th>`).join('');
    const pc = p => p._progress >= 100 ? 'good' : p._health === 'Delayed' ? 'bad' : p._health === 'At Risk' ? 'warn' : '';
    const dl = p => p.status === 'Completed' ? '<span class="muted">—</span>' : p._daysLeft === null ? '<span class="muted">—</span>' : p._daysLeft < 0 ? `<b style="color:${p.status === 'On Hold' ? 'var(--ink-3)' : 'var(--red)'}">${p._daysLeft}</b>` : `<b style="color:${p._daysLeft <= 14 ? '#A86F00' : 'var(--ink-2)'}">${p._daysLeft}</b>`;
    $('#scoreTbl').innerHTML = `<thead><tr>${th}</tr></thead><tbody>${rows.map(p => `<tr class="clickable" data-pid="${p.id}">
      <td><b>${esc(p.name)}</b></td><td>${catBadge(p.category)}</td>
      <td>${splitPeople(p.coordinator).length ? `<span class="flex">${avatar(splitPeople(p.coordinator)[0], 'xs')}<span class="small">${esc(p.coordinator)}</span></span>` : '<span class="muted">—</span>'}</td>
      <td>${statusPill(p.status)}</td><td>${healthPill(p._health)}</td>
      <td><div class="mini-prog"><div class="progress ${pc(p)}"><i style="width:${p._progress}%"></i></div><b>${p._progress}%</b></div></td>
      <td class="num">${p._done}/${p._total}</td><td class="num">${p._overdueTasks ? `<span class="badge red">${p._overdueTasks}</span>` : '<span class="muted">0</span>'}</td>
      <td class="nowrap">${fmtD(p.end_date)}</td><td class="num">${dl(p)}</td></tr>`).join('') || `<tr><td colspan="10" class="empty">No projects.</td></tr>`}</tbody>`;
  }

  window.addEventListener('resize', () => Object.values(charts).forEach(c => c.resize()));
  load();
})();
