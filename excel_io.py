# -*- coding: utf-8 -*-
"""Excel export / import using openpyxl only (works offline)."""
from io import BytesIO
from datetime import datetime

from openpyxl import Workbook, load_workbook
from openpyxl.styles import PatternFill, Font, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

from legacy_migration import norm_key

NAVY = '14254A'
ACCENT = 'F5A623'
HEAD_FILL = PatternFill('solid', start_color=NAVY, end_color=NAVY)
HEAD_FONT = Font(color='FFFFFF', bold=True, size=10)
OVERDUE_FILL = PatternFill('solid', start_color='FDE2E2', end_color='FDE2E2')
DONE_FILL = PatternFill('solid', start_color='E3F5EC', end_color='E3F5EC')
THIN = Side(style='thin', color='D9DEE7')
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)

PROJECT_COLS = [('Project ID', 'id', 10), ('Project Name', 'name', 36), ('Category', 'category', 10),
                ('Status', 'status', 18), ('Project Coordinator', 'coordinator', 22),
                ('Project Tester', 'tester', 20), ('Business User', 'business_user', 22),
                ('Department', 'dept', 16), ('Location', 'location', 10), ('Solution Type', 'solution_type', 14),
                ('External Team', 'external_team', 20), ('Start Date', 'start_date', 12),
                ('End Date', 'end_date', 12), ('Total Tasks', '_total', 11), ('Completed Tasks', '_done', 11),
                ('Progress %', '_pct', 11), ('Overdue Tasks', '_overdue', 11), ('URL', 'url', 30),
                ('Git URL', 'git_url', 30), ('Description', 'description', 40)]
TASK_COLS = [('Task ID', 'id', 9), ('Project Name', '_project', 34), ('Category', '_category', 10),
             ('Task Name', 'name', 40), ('Status', 'status', 18), ('Priority', 'priority', 10),
             ('Developer', 'developer', 24), ('Tester', 'tester', 18), ('Start Date', 'start_date', 12),
             ('End Date', 'end_date', 12), ('Overdue', '_overdue', 9), ('Plane ID', 'plane_id', 12),
             ('Comments', 'comments', 50)]


def is_overdue(end, status, today):
    return bool(end and end < today and (status or '') not in ('Completed', 'On Hold'))


def _style_sheet(ws, cols):
    for i, (label, _, width) in enumerate(cols, 1):
        c = ws.cell(row=1, column=i, value=label)
        c.fill, c.font, c.border = HEAD_FILL, HEAD_FONT, BORDER
        c.alignment = Alignment(vertical='center', horizontal='center', wrap_text=True)
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.row_dimensions[1].height = 30
    ws.freeze_panes = 'C2'
    ws.auto_filter.ref = f"A1:{get_column_letter(len(cols))}1"


def build_export(projects, today):
    wb = Workbook()
    ws = wb.active
    ws.title = 'Projects'
    _style_sheet(ws, PROJECT_COLS)
    wt = wb.create_sheet('Tasks')
    _style_sheet(wt, TASK_COLS)

    r = 2
    tr = 2
    for p in projects:
        tasks = [t for t in p.tasks if not t.is_deleted]
        done = sum(1 for t in tasks if t.status == 'Completed')
        over = sum(1 for t in tasks if is_overdue(t.end_date, t.status, today))
        extra = {'_total': len(tasks), '_done': done, '_overdue': over,
                 '_pct': round(100 * done / len(tasks)) if tasks else (100 if p.status == 'Completed' else 0)}
        for i, (_, key, _) in enumerate(PROJECT_COLS, 1):
            v = extra[key] if key in extra else getattr(p, key)
            c = ws.cell(row=r, column=i, value=v)
            c.border = BORDER
            if key in ('start_date', 'end_date') and v:
                c.number_format = 'DD-MMM-YYYY'
        if is_overdue(p.end_date, p.status, today):
            for i in range(1, len(PROJECT_COLS) + 1):
                ws.cell(row=r, column=i).fill = OVERDUE_FILL
        r += 1
        for t in sorted(tasks, key=lambda x: (x.start_date or datetime.max.date(), x.id)):
            od = is_overdue(t.end_date, t.status, today)
            vals = {'_project': p.name, '_category': p.category, '_overdue': 'YES' if od else ''}
            for i, (_, key, _) in enumerate(TASK_COLS, 1):
                v = vals[key] if key in vals else getattr(t, key)
                c = wt.cell(row=tr, column=i, value=v)
                c.border = BORDER
                if key in ('start_date', 'end_date') and v:
                    c.number_format = 'DD-MMM-YYYY'
                if key == 'comments':
                    c.alignment = Alignment(wrap_text=False)
            fill = OVERDUE_FILL if od else (DONE_FILL if t.status == 'Completed' else None)
            if fill:
                for i in range(1, len(TASK_COLS) + 1):
                    wt.cell(row=tr, column=i).fill = fill
            tr += 1
    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


TEMPLATE_PROJECT = [('project_name', 34), ('category', 10), ('status', 18), ('coordinator', 22), ('tester', 20),
                    ('business_user', 22), ('dept', 16), ('location', 10), ('solution_type', 14),
                    ('start_date', 12), ('end_date', 12), ('url', 30), ('git_url', 30), ('description', 40)]
TEMPLATE_TASK = [('project_name', 34), ('task_name', 40), ('status', 18), ('priority', 10), ('developer', 24),
                 ('tester', 18), ('start_date', 12), ('end_date', 12), ('plane_id', 12), ('comments', 50)]


def build_template(statuses, priorities, categories, locations, solution_types):
    wb = Workbook()
    ws = wb.active
    ws.title = 'Projects'
    wt = wb.create_sheet('Tasks')
    for sheet, cols in ((ws, TEMPLATE_PROJECT), (wt, TEMPLATE_TASK)):
        for i, (label, width) in enumerate(cols, 1):
            c = sheet.cell(row=1, column=i, value=label)
            c.fill, c.font = HEAD_FILL, HEAD_FONT
            sheet.column_dimensions[get_column_letter(i)].width = width
        sheet.freeze_panes = 'A2'
    ws.append(['Sample Project', 'GEN AI', 'Work in Progress', 'Coordinator Name', 'Tester Name', 'Business User',
               'AICoE', 'PEW', 'Application', '2026-01-05', '2026-03-31', 'http://server:port', 'http://gitlab/...', 'Short description'])
    wt.append(['Sample Project', 'Requirement gathering', 'Completed', 'High', 'Dev A, Dev B', 'Tester Name',
               '2026-01-05', '2026-01-15', 'AICOE-101', 'Any remarks'])

    def dv(sheet, col, values):
        v = DataValidation(type='list', formula1='"' + ','.join(values) + '"', allow_blank=True)
        sheet.add_data_validation(v)
        v.add(f'{col}2:{col}2000')
    dv(ws, 'B', categories)
    dv(ws, 'C', statuses)
    dv(ws, 'H', locations)
    dv(ws, 'I', solution_types)
    dv(wt, 'C', statuses)
    dv(wt, 'D', priorities)
    info = wb.create_sheet('Read Me')
    for line in ['HOW TO IMPORT',
                 '1. Projects sheet: one row per project. project_name is required.',
                 '2. Tasks sheet: one row per task. project_name must match a project (in this file or already in ProjectNest).',
                 '3. Existing projects are matched by name (case / spaces / punctuation ignored) - tasks are ADDED to them.',
                 '4. Dates: YYYY-MM-DD (or real Excel dates).',
                 '5. Developers: separate multiple names with commas.',
                 '6. Old single-sheet files (project_name + activity_name columns) are also accepted.',
                 '7. Delete the sample rows before importing.']:
        info.append([line])
    info['A1'].font = Font(bold=True, size=13, color=NAVY)
    info.column_dimensions['A'].width = 110
    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


ALIASES = {
    'project': 'project_name', 'projectname': 'project_name', 'name_of_project': 'project_name',
    'activity_name': 'task_name', 'activity': 'task_name', 'task': 'task_name', 'taskname': 'task_name',
    'department': 'dept', 'user': 'business_user', 'business_user': 'business_user',
    'agent_application': 'solution_type', 'agent/application': 'solution_type', 'type': 'solution_type',
    'project_coordinator': 'coordinator', 'coordinator': 'coordinator', 'project_tester': 'tester',
    'developers': 'developer', 'developer(s)': 'developer', 'plane': 'plane_id', 'plane_no': 'plane_id',
    'git': 'git_url', 'gitlab': 'git_url', 'remarks': 'comments', 'comment': 'comments',
    'project_status': 'project_status', 'task_status': 'status',
}


def _norm_header(h):
    k = str(h or '').strip().lower().replace(' ', '_')
    return ALIASES.get(k, k)


def _rows(ws):
    it = ws.iter_rows(values_only=True)
    try:
        headers = [_norm_header(h) for h in next(it)]
    except StopIteration:
        return []
    out = []
    for row in it:
        if not any(v not in (None, '') for v in row):
            continue
        out.append({headers[i]: row[i] for i in range(min(len(headers), len(row))) if headers[i]})
    return out


def import_workbook(stream, db, Project, Task, me, parse_date, clean):
    wb = load_workbook(stream, read_only=True, data_only=True)
    sheets = {s.title.strip().lower(): s for s in wb.worksheets}
    proj_rows = _rows(sheets['projects']) if 'projects' in sheets else []
    task_rows = _rows(sheets['tasks']) if 'tasks' in sheets else []
    if not proj_rows and not task_rows:       # legacy single-sheet format
        flat = _rows(wb.worksheets[0])
        proj_rows, task_rows = flat, [r for r in flat if clean(r.get('task_name')) or clean(r.get('developer'))]
    wb.close()

    existing = {norm_key(p.name): p for p in Project.query.filter_by(is_deleted=False).all()}
    created_p = updated_p = created_t = 0
    proj_fields = ['category', 'coordinator', 'tester', 'business_user', 'dept', 'location', 'solution_type',
                   'url', 'git_url', 'description', 'external_team']

    def get_project(row, allow_create=True):
        nonlocal created_p
        name = clean(row.get('project_name'), 255)
        if not name:
            return None
        key = norm_key(name)
        p = existing.get(key)
        if p is None and allow_create:
            p = Project(name=name, category='GEN AI', status='Not Started', created_by=me, updated_by=me)
            db.session.add(p)
            db.session.flush()
            existing[key] = p
            created_p += 1
        return p

    for row in proj_rows:
        is_new = norm_key(clean(row.get('project_name')) or '') not in existing
        p = get_project(row)
        if not p:
            continue
        for f in proj_fields:
            v = clean(row.get(f))
            if v and (is_new or not getattr(p, f)):
                if f == 'category':
                    v = 'CV' if v.upper() == 'CV' else 'GEN AI'
                setattr(p, f, v)
        st = clean(row.get('project_status')) or (clean(row.get('status')) if 'task_name' not in row else None)
        if st and (is_new or p.status == 'Not Started'):
            p.status = st
        for f in ('start_date', 'end_date'):
            d = parse_date(row.get(f))
            if d and (is_new or not getattr(p, f)):
                setattr(p, f, d)
        if not is_new:
            updated_p += 1

    for row in task_rows:
        p = get_project(row)
        if not p:
            continue
        name = clean(row.get('task_name'), 400) or p.name
        db.session.add(Task(project_id=p.id, name=name, status=clean(row.get('status')) or 'Not Started',
                            priority=clean(row.get('priority')), developer=clean(row.get('developer')),
                            tester=clean(row.get('tester')) if 'task_name' in row else None,
                            start_date=parse_date(row.get('start_date')), end_date=parse_date(row.get('end_date')),
                            comments=clean(row.get('comments')), plane_id=clean(row.get('plane_id'), 80),
                            created_by=me, updated_by=me))
        created_t += 1
    return dict(projects_created=created_p, projects_updated=updated_p, tasks_created=created_t)
