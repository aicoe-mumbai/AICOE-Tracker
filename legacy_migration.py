# -*- coding: utf-8 -*-
"""
One-time migration: old 'projects' table (one row = one activity) -> Project + Tasks.

Rows are grouped into one project using a normalised name, so spelling / case variants
such as 'GEOSPATIAL', 'GeoSpacial', 'Geo-Spatial', 'Geosspatial' or 'TaTNaV' / 'TatNav'
become ONE project with all their activities as tasks.

The old table is NOT dropped (kept as a safety net) and a full copy of the database is
written to backups/ before anything changes.
"""
import os
import re
import shutil
from collections import Counter, OrderedDict
from datetime import datetime

from sqlalchemy import text, inspect

SPELLING_FIXES = [
    (r'geos+pacial', 'geospatial'),
    (r'geos+patial', 'geospatial'),
    (r'spacial', 'spatial'),
    (r'facbrication', 'fabrication'),
    (r'enablenent', 'enablement'),
]

UNNAMED = 'Unnamed Project (Legacy)'


def fix_spelling(name):
    out = name
    for pat, rep in SPELLING_FIXES:
        def _r(m, rep=rep):
            s = m.group(0)
            if s.isupper():
                return rep.upper()
            if s[0].isupper():
                return rep[0].upper() + rep[1:]
            return rep
        out = re.sub(pat, _r, out, flags=re.I)
    # 'GeoSpatial' style after fixing 'GeoSpacial'
    return re.sub(r'\s+', ' ', out).strip()


def norm_key(name):
    s = fix_spelling(name or '').lower()
    s = re.sub(r'[^a-z0-9]+', '', s)
    return s or '__unnamed__'


def pick_display_name(variants):
    """variants: list of raw names (with repeats). Prefer mixed case, then most frequent,
    then fewest capitals (TatNav over TaTNaV)."""
    fixed = [fix_spelling(v) for v in variants if (v or '').strip()]
    if not fixed:
        return UNNAMED
    counts = Counter(fixed)

    def score(n):
        mixed = not n.isupper() and not n.islower()
        return (mixed, counts[n], -sum(1 for c in n if c.isupper()))
    best = max(counts, key=score)
    if best.islower():
        best = best[0].upper() + best[1:]
    return best


def _majority(values):
    vals = [v for v in values if v]
    return Counter(vals).most_common(1)[0][0] if vals else None


def _join_distinct(values):
    seen = OrderedDict()
    for v in values:
        if v:
            for part in [p.strip() for p in re.split(r'\s*,\s*', v) if p.strip()]:
                seen.setdefault(part.lower(), part)
    return ', '.join(seen.values()) or None


def _clean(v):
    if v is None:
        return None
    s = str(v).strip()
    return None if s.lower() in ('', 'none', 'nan', 'null') else s


def _clean_people(v):
    s = _clean(v)
    if not s:
        return None
    parts = [p.strip() for p in re.split(r'\s*,\s*', s) if p.strip()]
    return ', '.join(parts) or None


def _date(v):
    if not v:
        return None
    try:
        return datetime.strptime(str(v)[:10], '%Y-%m-%d').date()
    except ValueError:
        return None


def derive_project_status(statuses):
    s = [x or 'Not Started' for x in statuses]
    if not s:
        return 'Not Started'
    if all(x == 'Completed' for x in s):
        return 'Completed'
    for st in ('Work in Progress', 'Under Development'):
        if st in s:
            return 'Work in Progress'
    for st in ('Under UAT', 'Awaiting', 'On Hold'):
        if st in s:
            return st
    if 'Completed' in s:          # mix of completed + not started
        return 'Work in Progress'
    return 'Not Started'


def migrate_legacy_activities(db, db_path, Project, Task, ProjectFile, set_meta):
    insp = inspect(db.engine)
    if 'projects' not in insp.get_table_names():
        set_meta('legacy_migrated', '1')
        return
    cols = {c['name'] for c in insp.get_columns('projects')}
    if 'activity_name' not in cols:
        set_meta('legacy_migrated', '1')
        return
    if Task.query.filter(Task.legacy_id.isnot(None)).count() > 0:
        set_meta('legacy_migrated', '1')
        return

    # ---- safety backup of the whole DB file ----
    try:
        bdir = os.path.join(os.path.dirname(db_path), 'backups')
        os.makedirs(bdir, exist_ok=True)
        shutil.copy2(db_path, os.path.join(bdir, f"aico_tracker_before_v2_{datetime.now():%Y%m%d_%H%M%S}.db"))
    except Exception as e:
        print('Backup warning:', e)

    with db.engine.connect() as conn:
        rows = [dict(r._mapping) for r in conn.execute(text('SELECT * FROM projects ORDER BY id'))]
    if not rows:
        set_meta('legacy_migrated', '1')
        return

    groups = OrderedDict()
    for r in rows:
        groups.setdefault(norm_key(r.get('project_name')), []).append(r)

    n_proj = n_task = 0
    for key, items in groups.items():
        name = UNNAMED if key == '__unnamed__' else pick_display_name([i.get('project_name') for i in items])
        starts = [d for d in (_date(i.get('start_date')) for i in items) if d]
        ends = [d for d in (_date(i.get('end_date')) for i in items) if d]
        created = [i.get('created_at') for i in items if i.get('created_at')]
        p = Project(
            name=name,
            category=_majority([_clean(i.get('category')) for i in items]) or 'GEN AI',
            business_user=_join_distinct([_clean(i.get('user')) for i in items]),
            dept=_majority([_clean(i.get('dept')) for i in items]),
            location=_majority([_clean(i.get('location')) for i in items]),
            solution_type=_majority([_clean(i.get('agent_application')) for i in items]),
            external_team=_join_distinct([_clean(i.get('external_team')) for i in items]),
            start_date=min(starts) if starts else None,
            end_date=max(ends) if ends else None,
            status=derive_project_status([_clean(i.get('status')) for i in items]),
            url=next((_clean(i.get('url')) for i in items if _clean(i.get('url'))), None),
            created_by='legacy', updated_by='legacy',
        )
        if created:
            try:
                p.created_at = datetime.fromisoformat(str(min(created)))
            except ValueError:
                pass
        db.session.add(p)
        db.session.flush()
        n_proj += 1

        for i in items:
            task_name = _clean(i.get('activity_name')) or name
            t = Task(
                project_id=p.id, name=task_name[:400],
                status=_clean(i.get('status')) or 'Not Started',
                priority=_clean(i.get('priority')),
                developer=_clean_people(i.get('developer')),
                start_date=_date(i.get('start_date')), end_date=_date(i.get('end_date')),
                comments=_clean(i.get('comments')),
                created_by='legacy', updated_by='legacy', legacy_id=i.get('id'),
            )
            db.session.add(t)
            n_task += 1
            ap = _clean(i.get('attachment_path'))
            if ap:
                rel = ap.lstrip('/')
                full = os.path.join(os.path.dirname(db_path), rel)
                db.session.add(ProjectFile(
                    project_id=p.id, original_name=os.path.basename(rel), stored_path=rel,
                    size=os.path.getsize(full) if os.path.isfile(full) else 0, uploaded_by='legacy'))

    db.session.commit()
    set_meta('legacy_migrated', '1')
    set_meta('legacy_migrated_at', datetime.now().isoformat(timespec='seconds'))
    print(f'[ProjectNest] Legacy migration done: {len(rows)} activity rows -> {n_proj} projects / {n_task} tasks')
