/* AICoE ProjectNest - shared front-end utilities (no external libraries) */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  window.$ = $; window.$$ = $$;

  // ---------------------------------------------------------------- basics
  const esc = s => (s === null || s === undefined ? '' : String(s))
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const parseD = s => { if (!s) return null; const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
  const fmtD = s => { const d = parseD(s); return d ? `${String(d.getDate()).padStart(2, '0')}-${MONTHS[d.getMonth()]}-${String(d.getFullYear()).slice(2)}` : '—'; };
  const fmtDL = s => { const d = parseD(s); return d ? `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` : '—'; };
  const daysBetween = (a, b) => Math.round((b - a) / 86400000);
  const fmtSize = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? Math.round(n / 1024) + ' KB' : (n || 0) + ' B';
  const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  // ---------------------------------------------------------------- avatars
  const AV_COLORS = ['#1B3366', '#264486', '#3A5BA8', '#0E7C86', '#0E9F9A', '#5B5BD6', '#7340E0', '#C9631C', '#167A52', '#A0446E', '#4D5A6E', '#2457C5'];
  function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
  const avColor = s => AV_COLORS[hash(String(s).toLowerCase()) % AV_COLORS.length];
  function initials(name) {
    const n = String(name || '?').trim();
    if (/^\d+$/.test(n)) return n.slice(-2);
    const p = n.split(/\s+/).filter(Boolean);
    return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : (p[0] || '')[1] || '')).toUpperCase();
  }
  const avatar = (name, cls = '') => `<span class="avatar ${cls}" style="background:${avColor(name)}" title="${esc(name)}">${esc(initials(name))}</span>`;
  function paintAvatars(root) { $$('[data-avatar]', root).forEach(el => { el.style.background = avColor(el.dataset.avatar); el.textContent = initials(el.dataset.avatar); }); }

  // ---------------------------------------------------------------- API
  async function api(method, url, body) {
    const opt = { method, headers: { 'X-Requested-With': 'ProjectNest' }, credentials: 'same-origin' };
    if (body instanceof FormData) opt.body = body;
    else if (body !== undefined) { opt.body = JSON.stringify(body); opt.headers['Content-Type'] = 'application/json'; }
    const r = await fetch(url, opt);
    let data = {};
    try { data = await r.json(); } catch (e) { /* non json */ }
    if (r.status === 401) { toast('Session expired - redirecting to login', 'error'); setTimeout(() => location.href = '/login', 1200); throw new Error('401'); }
    if (!r.ok) { const msg = data.error || `Request failed (${r.status})`; toast(msg, 'error'); throw new Error(msg); }
    return data;
  }

  // ---------------------------------------------------------------- toast
  function toast(msg, type = 'info') {
    const icon = type === 'error' ? 'error_outline' : type === 'success' ? 'check_circle' : 'info';
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = `<i class="material-icons">${icon}</i><div>${esc(msg)}</div>`;
    $('#toasts').appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = 0; setTimeout(() => el.remove(), 300); }, type === 'error' ? 5200 : 3000);
  }

  // ---------------------------------------------------------------- modals
  function openModal(id) { const o = document.getElementById(id); o.classList.add('open'); document.body.style.overflow = 'hidden'; const f = o.querySelector('input:not([type=hidden]):not([type=file]),select,textarea'); if (f) setTimeout(() => f.focus(), 60); }
  function closeModal(id) { const o = typeof id === 'string' ? document.getElementById(id) : id; o.classList.remove('open'); if (!$$('.overlay.open').length) document.body.style.overflow = ''; }
  document.addEventListener('click', e => {
    const c = e.target.closest('[data-close]');
    if (c) { const o = c.closest('.overlay'); if (o) closeModal(o); }
    if (e.target.classList && e.target.classList.contains('overlay') && e.target.id !== 'confirmOv') closeModal(e.target);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { const open = $$('.overlay.open'); if (open.length) closeModal(open[open.length - 1]); else if (window.closeDrawer) window.closeDrawer(); }
  });

  function confirmBox({ title = 'Are you sure?', html = '', yes = 'Delete', danger = true, icon = 'delete_outline' } = {}) {
    return new Promise(resolve => {
      $('#cfTitle').textContent = title; $('#cfBody').innerHTML = html; $('#cfYes').textContent = yes;
      $('#cfYes').className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
      $('#cfIco').className = 'ico ' + (danger ? 'danger' : ''); $('#cfIco').innerHTML = `<i class="material-icons">${icon}</i>`;
      const ov = $('#confirmOv'); ov.classList.add('open');
      const done = v => { ov.classList.remove('open'); ov.removeEventListener('click', h); resolve(v); };
      const h = e => { const b = e.target.closest('[data-cf]'); if (b) done(b.dataset.cf === 'yes'); };
      ov.addEventListener('click', h);
    });
  }

  // ---------------------------------------------------------------- file viewer
  const FT = { pdf: ['PDF', '#D93F3F'], doc: ['DOC', '#2457C5'], docx: ['DOC', '#2457C5'], xls: ['XLS', '#167A52'], xlsx: ['XLS', '#167A52'], xlsm: ['XLS', '#167A52'], csv: ['CSV', '#167A52'],
    ppt: ['PPT', '#C9631C'], pptx: ['PPT', '#C9631C'], png: ['IMG', '#7340E0'], jpg: ['IMG', '#7340E0'], jpeg: ['IMG', '#7340E0'], gif: ['IMG', '#7340E0'], webp: ['IMG', '#7340E0'], svg: ['SVG', '#7340E0'],
    mp4: ['VID', '#0E7C86'], webm: ['VID', '#0E7C86'], mov: ['VID', '#0E7C86'], avi: ['VID', '#0E7C86'], zip: ['ZIP', '#4D5A6E'], rar: ['ZIP', '#4D5A6E'], '7z': ['ZIP', '#4D5A6E'], txt: ['TXT', '#4D5A6E'], md: ['MD', '#4D5A6E'], mpp: ['MPP', '#1B3366'] };
  const fileIcon = ext => { const [l, c] = FT[ext] || [(ext || 'FILE').slice(0, 4).toUpperCase(), '#8592AB']; return `<span class="fi" style="background:${c}">${esc(l)}</span>`; };
  function openViewer(f) {
    $('#vwTitle').textContent = f.name; $('#vwSub').textContent = [fmtSize(f.size), f.uploaded_by ? 'by ' + f.uploaded_by : '', f.uploaded_at || ''].filter(Boolean).join(' · ');
    $('#vwDownload').href = f.download_url; $('#vwNewTab').href = f.view_url; $('#vwFrame').src = f.view_url;
    openModal('viewerOv');
  }
  const viewerOv = document.getElementById('viewerOv');
  if (viewerOv) new MutationObserver(() => { if (!viewerOv.classList.contains('open')) $('#vwFrame').src = 'about:blank'; }).observe(viewerOv, { attributes: true });

  // ---------------------------------------------------------------- dropzone
  function dropzone(el, input, onChange) {
    const show = () => { const l = el.querySelector('.list'); const fs = Array.from(input.files || []); l.innerHTML = fs.length ? fs.map(f => `${esc(f.name)} <span class="muted">(${fmtSize(f.size)})</span>`).join('<br>') : ''; onChange && onChange(fs); };
    el.addEventListener('click', () => input.click());
    input.addEventListener('change', show);
    ['dragenter', 'dragover'].forEach(ev => el.addEventListener(ev, e => { e.preventDefault(); el.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(ev => el.addEventListener(ev, e => { e.preventDefault(); el.classList.remove('drag'); }));
    el.addEventListener('drop', e => { input.files = e.dataTransfer.files; show(); });
    return { reset() { input.value = ''; show(); } };
  }

  // ---------------------------------------------------------------- people picker
  function splitPeople(s) { return String(s || '').split(/\s*(?:,|&|\/|;|\band\b)\s*/i).map(x => x.trim()).filter(x => x.length > 0); }
  function peoplePicker(host, { multi = true, placeholder = 'Type a name…' } = {}) {
    host.classList.add('pp');
    host.innerHTML = `<div class="pp-box"><input type="text" placeholder="${esc(placeholder)}"></div><div class="pp-menu"></div>`;
    const box = host.querySelector('.pp-box'), inp = host.querySelector('input'), menu = host.querySelector('.pp-menu');
    let values = [], items = [], hl = -1, timer = null;
    const render = () => {
      box.querySelectorAll('.pp-tag').forEach(t => t.remove());
      values.forEach((v, i) => { const t = document.createElement('span'); t.className = 'pp-tag'; t.innerHTML = `${esc(v)}<button type="button" data-i="${i}"><i class="material-icons">close</i></button>`; box.insertBefore(t, inp); });
      inp.placeholder = values.length && !multi ? '' : placeholder;
      inp.style.display = (!multi && values.length) ? 'none' : '';
    };
    const add = v => { v = v.trim(); if (!v) return; if (!multi) values = []; if (!values.some(x => x.toLowerCase() === v.toLowerCase())) values.push(v); inp.value = ''; closeMenu(); render(); };
    const closeMenu = () => { menu.classList.remove('open'); hl = -1; };
    const showMenu = () => {
      const q = inp.value.trim();
      const list = items.filter(x => !values.some(v => v.toLowerCase() === x.name.toLowerCase()));
      let html = list.map((x, i) => `<div class="pp-item ${i === hl ? 'hl' : ''}" data-n="${esc(x.name)}">${avatar(x.name, 'xs')}<span>${esc(x.name)}</span>${x.psno ? `<span class="muted small">${esc(x.psno)}</span>` : ''}<span class="src">${x.source === 'directory' ? 'Directory' : ''}</span></div>`).join('');
      if (q && !list.some(x => x.name.toLowerCase() === q.toLowerCase())) html += `<div class="pp-item" data-n="${esc(q)}"><i class="material-icons mi-sm">add</i>Use "<b>${esc(q)}</b>"</div>`;
      menu.innerHTML = html; menu.classList.toggle('open', !!html);
    };
    const fetchItems = async () => { try { const r = await fetch('/api/people?q=' + encodeURIComponent(inp.value.trim())); items = await r.json(); } catch (e) { items = []; } showMenu(); };
    box.addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) { values.splice(+b.dataset.i, 1); render(); return; } inp.style.display = ''; inp.focus(); });
    inp.addEventListener('focus', () => { clearTimeout(timer); fetchItems(); });
    inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(fetchItems, 180); });
    inp.addEventListener('keydown', e => {
      const opts = $$('.pp-item', menu);
      if (e.key === 'ArrowDown') { e.preventDefault(); hl = Math.min(hl + 1, opts.length - 1); opts.forEach((o, i) => o.classList.toggle('hl', i === hl)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hl = Math.max(hl - 1, 0); opts.forEach((o, i) => o.classList.toggle('hl', i === hl)); }
      else if (e.key === 'Enter' || (e.key === ',' && multi)) { e.preventDefault(); if (hl >= 0 && opts[hl]) add(opts[hl].dataset.n); else add(inp.value); }
      else if (e.key === 'Backspace' && !inp.value && values.length) { values.pop(); render(); }
      else if (e.key === 'Escape') { closeMenu(); e.stopPropagation(); }
    });
    inp.addEventListener('blur', () => setTimeout(() => { if (inp.value.trim()) add(inp.value); closeMenu(); }, 160));
    menu.addEventListener('mousedown', e => { const it = e.target.closest('.pp-item'); if (it) { e.preventDefault(); add(it.dataset.n); } });
    render();
    return {
      get value() { const pending = inp.value.trim(); return [...values, ...(pending ? [pending] : [])].join(', '); },
      set value(v) { values = multi ? splitPeople(v) : (v ? [String(v).trim()] : []); inp.value = ''; render(); }
    };
  }

  // ---------------------------------------------------------------- domain: statuses / metrics
  const STATUS_COLORS = { 'Not Started': '#9AA5B8', 'Work in Progress': '#2F6FDE', 'Under Development': '#5B5BD6', 'Under UAT': '#8B5CF6', 'Awaiting': '#E8833A', 'On Hold': '#64748B', 'Completed': '#1E9E6A' };
  const HEALTH = ['On Track', 'At Risk', 'Delayed', 'On Hold', 'Not Started', 'Completed'];
  const HEALTH_COLORS = { 'On Track': '#1E9E6A', 'At Risk': '#E8A317', 'Delayed': '#D93F3F', 'On Hold': '#64748B', 'Not Started': '#B4BDCC', 'Completed': '#1B3366' };
  const HEALTH_ICON = { 'On Track': 'check_circle', 'At Risk': 'warning_amber', 'Delayed': 'error', 'On Hold': 'pause_circle', 'Not Started': 'radio_button_unchecked', 'Completed': 'verified' };
  const statusPill = s => `<span class="pill st-${slug(s || 'Not Started')}">${esc(s || 'Not Started')}</span>`;
  const healthPill = h => `<span class="pill h-${slug(h)}">${esc(h)}</span>`;
  const catBadge = c => `<span class="badge cat-${esc((c || 'GEN AI').replace(/\s+/g, '-'))}">${esc(c || 'GEN AI')}</span>`;
  const CLOSED = ['Completed', 'On Hold'];

  function isOverdue(end, status, today) { const e = parseD(end); return !!(e && e < today && !CLOSED.includes(status)); }

  // Developer name normalisation (so "rehan" and "Rehan" are one person)
  const devKey = n => n.toLowerCase().replace(/\s+/g, ' ').trim();
  function devDisplayMap(projects) {
    const m = {};
    projects.forEach(p => (p.tasks || []).forEach(t => splitPeople(t.developer).forEach(d => { const k = devKey(d); if (!m[k] || (m[k] === m[k].toLowerCase() && d !== d.toLowerCase())) m[k] = d; })));
    return m;
  }

  function enrich(projects, todayStr) {
    const today = parseD(todayStr);
    projects.forEach(p => {
      const ts = p.tasks || [];
      ts.forEach(t => { t._overdue = isOverdue(t.end_date, t.status, today); t._devs = splitPeople(t.developer).map(devKey);
        const e = parseD(t.end_date); t._daysLeft = e ? daysBetween(today, e) : null; t._project = p; });
      p._total = ts.length;
      p._done = ts.filter(t => t.status === 'Completed').length;
      p._overdueTasks = ts.filter(t => t._overdue).length;
      p._blocked = ts.filter(t => t.status === 'Awaiting' || t.status === 'On Hold').length;
      p._progress = p._total ? Math.round(100 * p._done / p._total) : (p.status === 'Completed' ? 100 : 0);
      p._overdue = isOverdue(p.end_date, p.status, today);
      const e = parseD(p.end_date); p._daysLeft = e ? daysBetween(today, e) : null;
      let h;
      if (p.status === 'Completed') h = 'Completed';
      else if (p.status === 'On Hold') h = 'On Hold';
      else if (p._overdue || p._overdueTasks > 0) h = 'Delayed';
      else if (p.status === 'Awaiting' || ts.some(t => t.status === 'Awaiting') || (p._daysLeft !== null && p._daysLeft <= 14 && p._progress < 75)) h = 'At Risk';
      else if (p.status === 'Not Started' && p._done === 0) h = 'Not Started';
      else h = 'On Track';
      p._health = h;
      p._devs = Array.from(new Set(ts.flatMap(t => t._devs)));
    });
    return projects;
  }

  // ---------------------------------------------------------------- filter engine (shared by dashboard + tracker)
  const FILTER_KEYS = ['category', 'project', 'pstatus', 'tstatus', 'developer', 'coordinator', 'location', 'solution', 'priority', 'health', 'q', 'overdue'];
  const FILTER_LABELS = { category: 'Category', project: 'Project', pstatus: 'Project status', tstatus: 'Task status', developer: 'Developer', coordinator: 'Coordinator', location: 'Location', solution: 'Type', priority: 'Priority', health: 'Health', q: 'Search', overdue: 'Overdue only', month: 'Due month' };
  function filtersFromURL() {
    const u = new URLSearchParams(location.search), f = {};
    FILTER_KEYS.forEach(k => { if (u.get(k)) f[k] = u.get(k); });
    // legacy parameter names from the old tracker
    if (u.get('status') && !f.tstatus) f.tstatus = u.get('status');
    if (u.get('project_name') && !f.q) f.q = u.get('project_name');
    if (u.get('activity_name') && !f.q) f.q = u.get('activity_name');
    if (u.get('agent_application') && !f.solution) f.solution = u.get('agent_application');
    if (u.get('month')) f.month = u.get('month');
    return f;
  }
  function filtersToQuery(f) { const u = new URLSearchParams(); Object.entries(f).forEach(([k, v]) => { if (v) u.set(k, v === true ? '1' : v); }); const s = u.toString(); return s ? '?' + s : ''; }
  const hasTaskFilter = f => !!(f.tstatus || f.developer || f.priority || f.overdue || f.month);

  function applyFilters(projects, f) {
    const q = (f.q || '').toLowerCase().trim();
    const out = [];
    for (const p of projects) {
      if (f.category && p.category !== f.category) continue;
      if (f.project && String(p.id) !== String(f.project)) continue;
      if (f.pstatus && p.status !== f.pstatus) continue;
      if (f.location && (p.location || '') !== f.location) continue;
      if (f.solution && (p.solution_type || '') !== f.solution) continue;
      if (f.health && p._health !== f.health) continue;
      if (f.coordinator && !splitPeople(p.coordinator).some(c => devKey(c) === devKey(f.coordinator))) continue;
      const projectText = [p.name, p.coordinator, p.tester, p.business_user, p.dept, p.description, p.external_team].join(' ').toLowerCase();
      const pMatchQ = !q || projectText.includes(q);
      let tasks = (p.tasks || []).filter(t => {
        if (f.tstatus && t.status !== f.tstatus) return false;
        if (f.developer && !t._devs.includes(devKey(f.developer))) return false;
        if (f.priority && (t.priority || '') !== f.priority) return false;
        if (f.overdue && !t._overdue) return false;
        if (f.month && (t.end_date || '').slice(0, 7) !== f.month) return false;
        if (q && !pMatchQ) return [t.name, t.comments, t.plane_id, t.developer, t.tester].join(' ').toLowerCase().includes(q);
        return true;
      });
      if (hasTaskFilter(f) && !tasks.length) continue;
      if (q && !pMatchQ && !tasks.length) continue;
      out.push(Object.assign({}, p, { _tasks: tasks }));
    }
    return out;
  }

  // ---------------------------------------------------------------- misc
  function setToday() { const d = new Date(); const el = $('#todayChip'); if (el) el.textContent = `${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; }
  document.addEventListener('DOMContentLoaded', () => {
    setToday(); paintAvatars();
    const t = $('#sbToggle'); if (t) t.addEventListener('click', () => { document.body.classList.toggle('sb-mini'); try { localStorage.setItem('pn_sb_mini', document.body.classList.contains('sb-mini') ? '1' : '0'); } catch (e) {} window.dispatchEvent(new Event('resize')); });
    if (window.innerWidth < 760) { const m = $('#sbMobile'); if (m) { m.style.display = 'inline-grid'; m.addEventListener('click', () => document.body.classList.toggle('sb-open')); } }
  });

  Object.assign(window, { esc, fmtD, fmtDL, parseD, daysBetween, fmtSize, slug, avatar, avColor, initials, paintAvatars, api, toast, openModal, closeModal,
    confirmBox, openViewer, fileIcon, dropzone, peoplePicker, splitPeople, STATUS_COLORS, HEALTH, HEALTH_COLORS, HEALTH_ICON, statusPill, healthPill,
    catBadge, enrich, applyFilters, filtersFromURL, filtersToQuery, FILTER_KEYS, FILTER_LABELS, hasTaskFilter, devKey, devDisplayMap, isOverdue, MONTHS });
})();
