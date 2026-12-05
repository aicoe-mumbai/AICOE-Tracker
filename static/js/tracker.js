/* Project Tracker - simple view */
(function () {
  'use strict';
  let DATA = null, PROJECTS = [], F = filtersFromURL(), OPEN = new Set(), DEVMAP = {};
  let editingProject = null, editingTask = null, taskProjectId = null, saveMode = 'save';
  const canEdit = window.PN.canEdit;
  const openParam = new URLSearchParams(location.search).get('open');
  if (openParam) OPEN.add(String(openParam));
  const MORE_KEYS = ['tstatus', 'coordinator', 'location', 'solution', 'priority', 'health', 'overdue'];

  // ------------------------------------------------------------ load
  async function load(keepScroll) {
    const y = window.scrollY;
    const r = await fetch('/api/portfolio', { credentials: 'same-origin' });
    if (r.status === 401) { location.href = '/login'; return; }
    DATA = await r.json();
    PROJECTS = enrich(DATA.projects, DATA.today);
    DEVMAP = devDisplayMap(PROJECTS);
    fillFilterOptions();
    syncControls();
    render();
    if (keepScroll) window.scrollTo(0, y);
    refreshView();
  }

  const uniq = arr => Array.from(new Set(arr.filter(Boolean))).sort((a, b) => a.localeCompare(b));
  function setOptions(sel, values, label) {
    const cur = sel.value;
    sel.innerHTML = `<option value="">${label}</option>` + values.map(v => `<option value="${esc(v.value ?? v)}">${esc(v.label ?? v)}</option>`).join('');
    sel.value = cur;
  }
  function fillFilterOptions() {
    const sorted = PROJECTS.slice().sort((a, b) => a.name.localeCompare(b.name));
    setOptions($('#fProject'), sorted.map(p => ({ value: p.id, label: p.name })), 'All projects');
    setOptions($('#fDeveloper'), Object.values(DEVMAP).sort((a, b) => a.localeCompare(b)), 'Any developer');
    const coords = {}; PROJECTS.forEach(p => splitPeople(p.coordinator).forEach(c => coords[devKey(c)] = coords[devKey(c)] || c));
    setOptions($('#fCoordinator'), Object.values(coords).sort(), 'Coordinator');
    setOptions($('#fLocation'), uniq([...DATA.lists.locations, ...PROJECTS.map(p => p.location)]), 'Location');
    setOptions($('#fSolution'), uniq([...DATA.lists.solution_types, ...PROJECTS.map(p => p.solution_type)]), 'Agent / App type');
    $('#deptList').innerHTML = uniq(PROJECTS.map(p => p.dept)).map(d => `<option value="${esc(d)}">`).join('');
    $('#tfProject').innerHTML = sorted.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  }

  // ------------------------------------------------------------ filters
  const CTRL = { q: '#fQ', project: '#fProject', pstatus: '#fPstatus', developer: '#fDeveloper', tstatus: '#fTstatus', coordinator: '#fCoordinator', location: '#fLocation', solution: '#fSolution', priority: '#fPriority', health: '#fHealth' };
  function syncControls() {
    Object.entries(CTRL).forEach(([k, s]) => { const el = $(s); el.value = F[k] || ''; if (F[k] && el.tagName === 'SELECT' && el.value !== F[k]) { el.insertAdjacentHTML('beforeend', `<option>${esc(F[k])}</option>`); el.value = F[k]; } el.classList.toggle('has-value', !!F[k]); });
    $('#fOverdue').checked = !!F.overdue;
    const nMore = MORE_KEYS.filter(k => F[k]).length;
    $('#moreN').textContent = nMore; $('#moreN').style.display = nMore ? '' : 'none';
    if (nMore) { $('#morePanel').classList.add('open'); $('#btnMore').classList.add('on'); }
    $('#btnClear').style.display = Object.values(F).some(Boolean) ? '' : 'none';
    const c = k => applyFilters(PROJECTS, Object.assign({}, F, { category: k })).length;
    $('#segCategory').innerHTML = [['', 'All'], ['GEN AI', 'GEN AI'], ['CV', 'CV']].map(([v, l]) => `<button type="button" data-v="${v}" class="${(F.category || '') === v ? 'on' : ''}">${l}<span class="cnt">${c(v)}</span></button>`).join('');
  }
  $('#segCategory').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; F.category = b.dataset.v; update(); });
  Object.entries(CTRL).forEach(([k, s]) => {
    const el = $(s);
    el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', () => { F[k] = el.value; clearTimeout(el._t); el._t = setTimeout(update, el.tagName === 'INPUT' ? 200 : 0); });
  });
  $('#fOverdue').addEventListener('change', e => { F.overdue = e.target.checked ? '1' : ''; update(); });
  $('#btnClear').addEventListener('click', () => { F = {}; update(); });
  $('#btnMore').addEventListener('click', () => { $('#morePanel').classList.toggle('open'); $('#btnMore').classList.toggle('on'); });
  $('#fSort').addEventListener('change', render);

  function update() { syncControls(); history.replaceState(null, '', location.pathname + filtersToQuery(F)); render(); }

  // ------------------------------------------------------------ list
  let lastList = [];
  function sortList(list) {
    const by = {
      name: (a, b) => a.name.localeCompare(b.name),
      end: (a, b) => (a.end_date || '9999').localeCompare(b.end_date || '9999'),
      updated: (a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''),
      progress: (a, b) => a._progress - b._progress,
    }[$('#fSort').value];
    return list.sort(by);
  }

  function render() {
    const list = sortList(applyFilters(PROJECTS, F));
    lastList = list;
    const nTasks = list.reduce((s, p) => s + p._tasks.length, 0);
    const filtered = Object.values(F).some(Boolean);
    $('#resultSummary').innerHTML = filtered
      ? `Showing <b>${list.length}</b> of ${PROJECTS.length} projects · <b>${nTasks}</b> tasks`
      : `<b>${PROJECTS.length}</b> projects · <b>${nTasks}</b> tasks`;
    $('#btnExport').href = '/export' + (list.length !== PROJECTS.length ? '?ids=' + list.map(p => p.id).join(',') : '');
    const el = $('#plist');
    if (!list.length) { el.innerHTML = `<div class="card empty"><i class="material-icons">search_off</i>No projects found.<div style="margin-top:12px"><button class="btn btn-sm" onclick="document.getElementById('btnClear').click()">Clear filters</button></div></div>`; return; }
    el.innerHTML = list.map(projectHTML).join('');
    if (openParam && !render._done) { render._done = true; const t = el.querySelector(`.prj[data-id="${openParam}"]`); if (t) { t.scrollIntoView({ block: 'center' }); t.classList.add('flash-new'); } }
  }

  function projectHTML(p) {
    const open = OPEN.has(String(p.id));
    const coord = splitPeople(p.coordinator);
    const bits = [coord.length ? esc(coord.join(', ')) : null, p.location ? esc(p.location) : null,
      (p.start_date || p.end_date) ? `${fmtD(p.start_date)} → ${fmtD(p.end_date)}` : null].filter(Boolean);
    const pc = p._progress >= 100 ? 'good' : p._overdueTasks ? 'bad' : '';
    return `<div class="prj ${open ? 'open' : ''}" data-id="${p.id}">
      <div class="prow" data-act="toggle">
        <i class="material-icons chev">chevron_right</i>
        <div class="pmain">
          <div class="pname">${esc(p.name)} ${catBadge(p.category)} ${p._overdueTasks ? `<span class="late">${p._overdueTasks} overdue</span>` : ''}</div>
          <div class="psub">${bits.join(' &nbsp;·&nbsp; ') || 'No details yet'}</div>
        </div>
        <div class="pstat">${canEdit ? statusSelect('p', p.id, p.status) : statusPill(p.status)}</div>
        <div class="pprog"><div class="lbl"><span>${p._total ? `<b>${p._done}</b>/${p._total} tasks done` : "No tasks yet"}</span><b>${p._total ? p._progress + "%" : ""}</b></div><div class="progress ${pc}"><i style="width:${p._progress}%"></i></div></div>
        <div class="pact">
          <button class="icon-btn eye" data-act="view" title="View full project"><i class="material-icons">visibility</i></button>
          ${canEdit ? `<button class="btn-task" data-act="addtask"><i class="material-icons mi-sm">add</i>Task</button>` : ''}
          <button class="icon-btn" data-act="menu" title="More"><i class="material-icons">more_vert</i></button>
          <div class="menu">
            <button data-act="view"><i class="material-icons mi-sm">visibility</i>View full project</button>
            ${canEdit ? `<button data-act="edit"><i class="material-icons mi-sm">edit</i>Edit project</button>
            <button data-act="delete" class="danger"><i class="material-icons mi-sm">delete_outline</i>Delete project</button>` : ''}
          </div>
        </div>
      </div>
      <div class="ptasks">${open ? tasksHTML(p) : ''}</div>
    </div>`;
  }

  function statusSelect(kind, id, st) {
    return `<select class="pill-select st-${slug(st)}" data-status="${kind}" data-id="${id}" title="Change status">${DATA.lists.statuses.map(s => `<option ${s === st ? 'selected' : ''}>${s}</option>`).join('')}</select>`;
  }

  function tasksHTML(p) {
    const fp = lastList.find(x => x.id === p.id) || p;
    const ts = fp._tasks || p.tasks;
    if (!ts.length) return `<div class="no-tasks">No tasks yet.${canEdit ? ` <button class="add-row" data-act="addtask"><i class="material-icons mi-sm">add_circle_outline</i>Add the first task</button>` : ''}</div>`;
    const hidden = p._total - ts.length;
    const rows = ts.map(t => {
      const end = t._overdue ? `<span style="color:var(--red);font-weight:700">${fmtD(t.end_date)}</span>` : fmtD(t.end_date);
      return `<tr class="${t._overdue ? 'overdue' : ''}" data-tid="${t.id}">
        <td><span class="tn" data-act="tview">${esc(t.name)}</span>${t.priority === 'High' || t.priority === 'Critical' ? ` <i class="material-icons flag" title="${esc(t.priority)} priority">flag</i>` : ''}
          ${t.comments ? `<div class="tc" title="${esc(t.comments)}">${esc(t.comments)}</div>` : ''}</td>
        <td>${canEdit ? statusSelect('t', t.id, t.status) : statusPill(t.status)}</td>
        <td>${esc(t.developer || '—')}</td>
        <td>${esc(t.tester || '—')}</td>
        <td class="nowrap">${t.start_date || t.end_date ? `${fmtD(t.start_date)} → ${end}` : '—'}</td>
        <td>${t.plane_id ? `<span class="plane">${esc(t.plane_id)}</span>` : '—'}</td>
        <td class="ta"><button class="icon-btn eye" data-act="tview" title="View full task"><i class="material-icons mi-sm">visibility</i></button>${canEdit ? `<button class="icon-btn" data-act="tedit" title="Edit"><i class="material-icons mi-sm">edit</i></button><button class="icon-btn danger" data-act="tdelete" title="Delete"><i class="material-icons mi-sm">delete_outline</i></button>` : ''}</td>
      </tr>`;
    }).join('');
    return `<table class="ttbl"><thead><tr><th>Task</th><th>Status</th><th>Developer</th><th>Tester</th><th>Dates</th><th>Plane ID</th><th></th></tr></thead><tbody>${rows}</tbody></table>
      ${hidden ? `<div class="small muted" style="margin-top:8px">${hidden} more task(s) hidden by filters</div>` : ''}
      ${canEdit ? `<button class="add-row" data-act="addtask"><i class="material-icons mi-sm">add_circle_outline</i>Add task</button>` : ''}`;
  }

  // ------------------------------------------------------------ interactions
  const byId = id => PROJECTS.find(p => String(p.id) === String(id));
  const taskById = id => { for (const p of PROJECTS) { const t = p.tasks.find(x => String(x.id) === String(id)); if (t) return t; } return null; };
  const closeMenus = () => $$('.menu.open').forEach(m => m.classList.remove('open'));
  document.addEventListener('click', e => { if (!e.target.closest('.pact')) closeMenus(); });

  $('#plist').addEventListener('click', e => {
    if (e.target.closest('select')) return;
    const a = e.target.closest('[data-act]'); if (!a) return;
    const card = e.target.closest('.prj'); const p = byId(card.dataset.id);
    const tr = e.target.closest('tr[data-tid]'); const t = tr ? taskById(tr.dataset.tid) : null;
    const act = a.dataset.act;
    if (act !== 'toggle') e.stopPropagation();
    if (act === 'toggle') {
      const id = String(p.id);
      if (OPEN.has(id)) { OPEN.delete(id); card.classList.remove('open'); }
      else { OPEN.add(id); card.querySelector('.ptasks').innerHTML = tasksHTML(p); card.classList.add('open'); }
    } else if (act === 'menu') { const m = card.querySelector('.menu'); const was = m.classList.contains('open'); closeMenus(); if (!was) m.classList.add('open'); }
    else if (act === 'addtask') { closeMenus(); openTaskForm(p, null); }
    else if (act === 'view') { closeMenus(); openProjectView(p.id); }
    else if (act === 'edit') { closeMenus(); openProjectForm(p); }
    else if (act === 'delete') { closeMenus(); deleteProject(p); }
    else if (act === 'tview') openTaskFull(t.id);
    else if (act === 'tedit') openTaskForm(p, t);
    else if (act === 'tdelete') deleteTask(t);
  });
  $('#plist').addEventListener('click', e => { if (e.target.closest('select[data-status]')) e.stopPropagation(); }, true);
  $('#plist').addEventListener('change', async e => {
    const s = e.target.closest('select[data-status]'); if (!s) return;
    const url = s.dataset.status === 'p' ? `/api/projects/${s.dataset.id}` : `/api/tasks/${s.dataset.id}`;
    try { await api('PUT', url, { status: s.value }); toast(`Status changed to "${s.value}"`, 'success'); } catch (x) { }
    load(true);
  });

  // ------------------------------------------------------------ project form
  const ppCoord = peoplePicker($('#ppCoordinator'), { multi: true, placeholder: 'Coordinator name…' });
  const ppTester = peoplePicker($('#ppTester'), { multi: true, placeholder: 'Tester name…' });
  const ppUser = peoplePicker($('#ppUser'), { multi: true, placeholder: 'Business user…' });
  const pfDrop = dropzone($('#pfDrop'), $('#pfFiles'));
  if ($('#btnNewProject')) $('#btnNewProject').addEventListener('click', () => openProjectForm(null));

  function openProjectForm(p) {
    editingProject = p;
    const f = $('#projectForm'); f.reset(); pfDrop.reset();
    $('#pfTitle').textContent = p ? 'Edit Project' : 'New Project';
    $('#pfSaveAdd').style.display = p ? 'none' : '';
    ['name', 'category', 'status', 'start_date', 'end_date', 'dept', 'location', 'solution_type', 'external_team', 'url', 'git_url', 'description']
      .forEach(k => { if (f.elements[k]) f.elements[k].value = p ? (p[k] || '') : (k === 'category' ? (F.category || 'GEN AI') : k === 'status' ? 'Not Started' : ''); });
    ppCoord.value = p ? p.coordinator : ''; ppTester.value = p ? p.tester : ''; ppUser.value = p ? p.business_user : '';
    renderExistingFiles(p);
    $('#pfMore').open = !!(p && (p.external_team || p.description));
    openModal('projectOv');
  }
  function renderExistingFiles(p) {
    $('#pfExisting').innerHTML = p && p.files.length ? p.files.map(fl => `<div class="file">${fileIcon(fl.ext)}<div class="grow"><div class="fn">${esc(fl.name)}</div><div class="fm">${fmtSize(fl.size)} · ${esc(fl.uploaded_at || '')}</div></div>
      <button type="button" class="icon-btn danger" data-delfile="${fl.id}" title="Remove attachment"><i class="material-icons">delete_outline</i></button></div>`).join('') : '';
  }
  $('#pfExisting').addEventListener('click', async e => {
    const b = e.target.closest('[data-delfile]'); if (!b) return;
    if (!await confirmBox({ title: 'Remove attachment?', html: 'The file will be permanently removed from this project.', yes: 'Remove' })) return;
    const r = await api('DELETE', `/api/files/${b.dataset.delfile}`);
    editingProject = Object.assign(editingProject, { files: r.project.files }); renderExistingFiles(editingProject); load(true);
  });
  $('#pfSaveAdd').addEventListener('click', () => saveMode = 'addtask');
  $('#pfSave').addEventListener('click', () => saveMode = 'save');
  $('#projectForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, fd = new FormData(f);
    fd.set('coordinator', ppCoord.value); fd.set('tester', ppTester.value); fd.set('business_user', ppUser.value);
    if (fd.get('start_date') && fd.get('end_date') && fd.get('end_date') < fd.get('start_date')) { toast('End date cannot be before start date', 'error'); return; }
    const btns = $$('button[type=submit]', f); btns.forEach(b => b.disabled = true);
    try {
      const r = editingProject ? await api('POST', `/api/projects/${editingProject.id}`, fd) : await api('POST', '/api/projects', fd);
      closeModal('projectOv');
      toast(editingProject ? 'Project updated' : 'Project created', 'success');
      OPEN.add(String(r.project.id));
      await load(true);
      const card = $(`.prj[data-id="${r.project.id}"]`); if (card) { card.scrollIntoView({ block: 'center', behavior: 'smooth' }); card.classList.add('flash-new'); }
      if (!editingProject && saveMode === 'addtask') openTaskForm(byId(r.project.id), null);
    } catch (x) { /* toast shown */ } finally { btns.forEach(b => b.disabled = false); }
  });

  async function deleteProject(p) {
    const ok = await confirmBox({ title: `Delete "${p.name}"?`, html: `The project and its <b>${p._total}</b> task(s) will move to the <b>Recycle Bin</b>. Admins can restore it from there.`, yes: 'Move to Recycle Bin' });
    if (!ok) return;
    await api('DELETE', `/api/projects/${p.id}`);
    toast('Project moved to Recycle Bin', 'success'); closeModal('fullOv'); load(true);
  }

  // ------------------------------------------------------------ task form
  const ppDev = peoplePicker($('#ppDev'), { multi: true, placeholder: 'Add developers…' });
  const ppTT = peoplePicker($('#ppTTester'), { multi: true, placeholder: 'Tester…' });
  function openTaskForm(p, t) {
    editingTask = t; taskProjectId = p.id;
    const f = $('#taskForm'); f.reset();
    $('#tfTitle').textContent = t ? 'Edit Task' : 'Add Task';
    $('#tfSub').textContent = p.name;
    $('#tfProjectWrap').style.display = t ? '' : 'none';
    $('#tfSaveNext').style.display = t ? 'none' : '';
    ['name', 'status', 'priority', 'start_date', 'end_date', 'comments', 'plane_id'].forEach(k => f.elements[k].value = t ? (t[k] || '') : (k === 'status' ? 'Not Started' : ''));
    $('#tfProject').value = p.id;
    ppDev.value = t ? t.developer : ''; ppTT.value = t ? t.tester : '';
    durHint(); openModal('taskOv');
  }
  function durHint() { const f = $('#taskForm'); const a = parseD(f.elements.start_date.value), b = parseD(f.elements.end_date.value); $('#tfDur').innerHTML = a && b ? (b < a ? '<span style="color:var(--red)">End is before start</span>' : `Duration: <b>${daysBetween(a, b) + 1}</b> day(s)`) : ''; }
  ['start_date', 'end_date'].forEach(n => $('#taskForm').elements[n].addEventListener('change', durHint));
  $('#tfSaveNext').addEventListener('click', () => saveMode = 'next');
  $('#tfSave').addEventListener('click', () => saveMode = 'save');
  $('#taskForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    const body = { name: f.elements.name.value, status: f.elements.status.value, priority: f.elements.priority.value, start_date: f.elements.start_date.value,
      end_date: f.elements.end_date.value, comments: f.elements.comments.value, plane_id: f.elements.plane_id.value, developer: ppDev.value, tester: ppTT.value };
    if (body.start_date && body.end_date && body.end_date < body.start_date) { toast('End date cannot be before start date', 'error'); return; }
    if (editingTask) body.project_id = $('#tfProject').value;
    const btns = $$('button[type=submit]', f); btns.forEach(b => b.disabled = true);
    try {
      if (editingTask) await api('PUT', `/api/tasks/${editingTask.id}`, body);
      else await api('POST', `/api/projects/${taskProjectId}/tasks`, body);
      toast(editingTask ? 'Task updated' : 'Task added', 'success');
      OPEN.add(String(editingTask ? body.project_id : taskProjectId));
      await load(true);
      if (!editingTask && saveMode === 'next') { const keep = { start_date: body.start_date, end_date: body.end_date, developer: body.developer }; openTaskForm(byId(taskProjectId), null); f.elements.start_date.value = keep.start_date; f.elements.end_date.value = keep.end_date; ppDev.value = keep.developer; durHint(); }
      else closeModal('taskOv');
    } catch (x) { } finally { btns.forEach(b => b.disabled = false); }
  });

  async function deleteTask(t) {
    if (VIEW && VIEW.type === 'task' && VIEW.id === t.id) VIEW.pid = t._project.id;
    const ok = await confirmBox({ title: 'Delete task?', html: `"<b>${esc(t.name)}</b>" will move to the <b>Recycle Bin</b>.`, yes: 'Move to Recycle Bin' });
    if (!ok) return;
    await api('DELETE', `/api/tasks/${t.id}`);
    toast('Task moved to Recycle Bin', 'success'); load(true);
  }

  // ------------------------------------------------------------ full-window views (eye icon)
  let VIEW = null;   // {type:'project'|'task', id}
  const fv = (k, v, cls = '') => `<div class="fv-f ${cls}"><div class="k">${k}</div><div class="v">${v === null || v === undefined || v === '' ? '<span class="muted">—</span>' : v}</div></div>`;
  const linkOrDash = u => u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a>` : '';
  const multiline = s => s ? esc(s).replace(/\n/g, '<br>') : '';
  function dueText(t) {
    if (t.status === 'Completed') return '<span style="color:var(--green);font-weight:700">Completed</span>';
    if (t._daysLeft === null || t._daysLeft === undefined) return '';
    if (t._overdue) return `<span style="color:var(--red);font-weight:700">${-t._daysLeft} day(s) overdue</span>`;
    if (t._daysLeft < 0) return `${-t._daysLeft} day(s) past end date`;
    return t._daysLeft === 0 ? '<b>Due today</b>' : `${t._daysLeft} day(s) left`;
  }
  function taskBlock(t, i, withActions) {
    return `<div class="fv-task ${t._overdue ? 'is-overdue' : ''}" data-tid="${t.id}">
      <div class="fv-task-h"><span class="num">${i + 1}</span><span class="tt">${esc(t.name)}</span>${statusPill(t.status)}
        ${t.priority ? `<span class="prio prio-${esc(t.priority)}"><i class="material-icons mi-sm">flag</i>${esc(t.priority)}</span>` : ''}
        ${withActions && canEdit ? `<span class="acts"><button class="icon-btn" data-fv="tedit" title="Edit task"><i class="material-icons mi-sm">edit</i></button><button class="icon-btn danger" data-fv="tdelete" title="Delete task"><i class="material-icons mi-sm">delete_outline</i></button></span>` : ''}</div>
      <div class="fv-grid four">
        ${fv('Developer(s)', esc(t.developer))}${fv('Tester', esc(t.tester))}${fv('Start date', t.start_date ? fmtDL(t.start_date) : '')}${fv('End date', t.end_date ? fmtDL(t.end_date) : '')}
        ${fv('Plane ID', t.plane_id ? `<span class="plane">${esc(t.plane_id)}</span>` : '')}${fv('Priority', esc(t.priority))}${fv('Timeline', dueText(t))}${fv('Last updated', t.updated_at ? `${esc(t.updated_at)}${t.updated_by ? ' · ' + esc(t.updated_by) : ''}` : '')}
        ${fv('Comments', multiline(t.comments), 'wide')}
      </div></div>`;
  }

  function openProjectView(pid) {
    const p = byId(pid); if (!p) return;
    VIEW = { type: 'project', id: p.id };
    const sc = {}; p.tasks.forEach(t => sc[t.status] = (sc[t.status] || 0) + 1);
    const days = p._daysLeft === null ? '—' : p.status === 'Completed' ? '✓' : (p._daysLeft < 0 ? `${-p._daysLeft}d late` : `${p._daysLeft}d`);
    $('#fullBox').className = 'modal fv';
    $('#fullBox').innerHTML = `
      <div class="fv-h project">
        <div class="fv-h-top">
          <div class="fv-kicker"><i class="material-icons mi-sm">folder_open</i> Project</div>
          <div class="fv-h-acts">
            ${canEdit ? `<button class="btn btn-sm btn-accent" data-fv="addtask"><i class="material-icons">add</i> Add task</button><button class="btn btn-sm fv-light" data-fv="edit"><i class="material-icons">edit</i> Edit</button><button class="btn btn-sm fv-light" data-fv="delete"><i class="material-icons">delete_outline</i> Delete</button>` : ''}
            <button class="btn btn-sm fv-light" onclick="window.print()"><i class="material-icons">print</i> Print</button>
            <button class="icon-btn fv-x" data-close title="Close"><i class="material-icons">close</i></button>
          </div>
        </div>
        <h2>${esc(p.name)}</h2>
        <div class="fv-badges">${catBadge(p.category)}${statusPill(p.status)}${healthPill(p._health)}${p.solution_type ? `<span class="badge soft">${esc(p.solution_type)}</span>` : ''}</div>
        <div class="fv-stats">
          <div><b>${p._progress}%</b><span>Complete</span><div class="progress"><i style="width:${p._progress}%"></i></div></div>
          <div><b>${p._done}/${p._total}</b><span>Tasks done</span></div>
          <div><b class="${p._overdueTasks ? 'red' : ''}">${p._overdueTasks}</b><span>Overdue tasks</span></div>
          <div><b>${days}</b><span>${p._daysLeft !== null && p._daysLeft < 0 && p.status !== 'Completed' ? 'Past end date' : 'Days left'}</span></div>
        </div>
      </div>
      <div class="fv-b">
        <div class="fv-sec">Project information</div>
        <div class="fv-grid">
          ${fv('Project coordinator', esc(p.coordinator))}${fv('Project tester', esc(p.tester))}${fv('User (business)', esc(p.business_user))}
          ${fv('Department', esc(p.dept))}${fv('Location', esc(p.location))}${fv('Category', esc(p.category))}
          ${fv('Start date', p.start_date ? fmtDL(p.start_date) : '')}${fv('End date', p.end_date ? fmtDL(p.end_date) : '')}${fv('Status', esc(p.status))}
          ${fv('Application URL', linkOrDash(p.url))}${fv('Git URL', linkOrDash(p.git_url))}${fv('Agent / App type', esc(p.solution_type))}
          ${fv('External team', esc(p.external_team), 'wide')}
          ${fv('Description / remarks', multiline(p.description), 'wide')}
          ${fv('Created', p.created_at ? `${esc(p.created_at)} · ${esc(p.created_by || '')}` : '')}${fv('Last updated', p.updated_at ? `${esc(p.updated_at)} · ${esc(p.updated_by || '')}` : '')}
        </div>

        <div class="fv-sec">Attachments · ${p.files.length}</div>
        <div class="files fv-files">${p.files.map(fl => `<div class="file">${fileIcon(fl.ext)}<div class="grow"><div class="fn">${esc(fl.name)}</div><div class="fm">${fmtSize(fl.size)} · ${esc(fl.uploaded_at || '')}</div></div>
          <button class="icon-btn" data-fview="${fl.id}" title="Open"><i class="material-icons">visibility</i></button><a class="icon-btn" href="${fl.download_url}" title="Download"><i class="material-icons">download</i></a>
          ${canEdit ? `<button class="icon-btn danger" data-fdel="${fl.id}" title="Delete"><i class="material-icons">delete_outline</i></button>` : ''}</div>`).join('') || '<span class="muted small">No attachments.</span>'}</div>
        ${canEdit ? `<div class="dropzone" id="fvDrop" style="margin-top:10px;padding:12px"><i class="material-icons">upload</i>Add attachments<div class="list"></div></div><input type="file" id="fvFiles" multiple hidden>` : ''}

        <div class="fv-sec">Tasks · ${p._total} <span class="fv-sc">${Object.entries(sc).map(([s, n]) => `<span class="pill st-${slug(s)}">${esc(s)} · ${n}</span>`).join('')}</span></div>
        ${p.tasks.length ? p.tasks.map((t, i) => taskBlock(t, i, true)).join('') : '<div class="no-tasks">No tasks yet.</div>'}
      </div>`;
    openModal('fullOv');
    const box = $('#fullBox');
    if (canEdit) dropzone($('#fvDrop'), $('#fvFiles'), async files => {
      if (!files.length) return;
      const fd = new FormData(); files.forEach(f => fd.append('attachments', f));
      const r = await api('POST', `/api/projects/${p.id}/files`, fd); toast(`${r.saved} file(s) uploaded`, 'success'); load(true);
    });
    box.onclick = async e => {
      const v = e.target.closest('[data-fview]'); if (v) return openViewer(p.files.find(f => String(f.id) === v.dataset.fview));
      const d = e.target.closest('[data-fdel]');
      if (d) { if (!await confirmBox({ title: 'Delete attachment?', html: 'This file will be permanently removed.' })) return; await api('DELETE', `/api/files/${d.dataset.fdel}`); toast('Attachment deleted', 'success'); load(true); return; }
      const a = e.target.closest('[data-fv]'); if (!a) return;
      const tEl = e.target.closest('[data-tid]'); const t = tEl ? taskById(tEl.dataset.tid) : null;
      if (a.dataset.fv === 'addtask') openTaskForm(p, null);
      else if (a.dataset.fv === 'edit') openProjectForm(p);
      else if (a.dataset.fv === 'delete') deleteProject(p);
      else if (a.dataset.fv === 'tedit') openTaskForm(p, t);
      else if (a.dataset.fv === 'tdelete') deleteTask(t);
    };
  }

  function openTaskFull(tid) {
    const t = taskById(tid); if (!t) return; const p = t._project;
    VIEW = { type: 'task', id: t.id };
    $('#fullBox').className = 'modal fv fv-narrow';
    $('#fullBox').innerHTML = `
      <div class="fv-h task st-band-${slug(t.status)}">
        <div class="fv-h-top">
          <div class="fv-kicker"><i class="material-icons mi-sm">task_alt</i> Task · <a href="#" data-fv="project">${esc(p.name)}</a></div>
          <div class="fv-h-acts">
            ${canEdit ? `<button class="btn btn-sm btn-primary" data-fv="tedit"><i class="material-icons">edit</i> Edit</button><button class="btn btn-sm" data-fv="tdelete"><i class="material-icons">delete_outline</i> Delete</button>` : ''}
            <button class="icon-btn" data-close title="Close"><i class="material-icons">close</i></button>
          </div>
        </div>
        <h2>${esc(t.name)}</h2>
        <div class="fv-badges">${catBadge(p.category)}${statusPill(t.status)}${t.priority ? `<span class="prio prio-${esc(t.priority)}"><i class="material-icons mi-sm">flag</i>${esc(t.priority)} priority</span>` : ''}${t._overdue ? '<span class="late">Overdue</span>' : ''}</div>
      </div>
      <div class="fv-b">
        <div class="fv-grid">
          ${fv('Project', `<a href="#" data-fv="project">${esc(p.name)}</a>`)}${fv('Status', esc(t.status))}${fv('Priority', esc(t.priority))}
          ${fv('Developer(s)', esc(t.developer))}${fv('Tester', esc(t.tester))}${fv('Plane ID', t.plane_id ? `<span class="plane">${esc(t.plane_id)}</span>` : '')}
          ${fv('Start date', t.start_date ? fmtDL(t.start_date) : '')}${fv('End date', t.end_date ? fmtDL(t.end_date) : '')}${fv('Timeline', dueText(t))}
          ${fv('Comments', multiline(t.comments), 'wide')}
          ${fv('Created', t.created_at ? `${esc(t.created_at)} · ${esc(t.created_by || '')}` : '')}${fv('Last updated', t.updated_at ? `${esc(t.updated_at)} · ${esc(t.updated_by || '')}` : '')}${fv('Project coordinator', esc(p.coordinator))}
        </div>
      </div>`;
    openModal('fullOv');
    $('#fullBox').onclick = e => {
      const a = e.target.closest('[data-fv]'); if (!a) return; e.preventDefault();
      if (a.dataset.fv === 'project') openProjectView(p.id);
      else if (a.dataset.fv === 'tedit') openTaskForm(p, t);
      else if (a.dataset.fv === 'tdelete') deleteTask(t);
    };
  }
  function refreshView() {
    if (!VIEW || !$('#fullOv').classList.contains('open')) return;
    if (VIEW.type === 'project') { if (byId(VIEW.id)) openProjectView(VIEW.id); else closeModal('fullOv'); }
    else { if (taskById(VIEW.id)) openTaskFull(VIEW.id); else if (VIEW.pid) openProjectView(VIEW.pid); else closeModal('fullOv'); }
  }

  // ------------------------------------------------------------ import
  const imDrop = dropzone($('#imDrop'), $('#imFile'));
  $('#importForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!$('#imFile').files.length) { toast('Choose an Excel file first', 'error'); return; }
    const fd = new FormData(); fd.append('excel_file', $('#imFile').files[0]);
    const r = await api('POST', '/api/import', fd);
    closeModal('importOv'); imDrop.reset();
    toast(`Imported: ${r.projects_created} new project(s), ${r.tasks_created} task(s)`, 'success');
    load(true);
  });

  load();
})();
