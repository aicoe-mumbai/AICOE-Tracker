# -*- coding: utf-8 -*-
"""
AICoE ProjectNest v2 - Project Portfolio Tracker
------------------------------------------------
Project-centric tracker (Project -> Tasks), executive dashboard, recycle bin,
access management, key highlights and member-wise project plans.

Runs fully on-prem: no CDN, no external fonts, no internet calls.
The only network calls are to your INTERNAL services (LDAP directory service
for login and the optional ERP employee directory for name lookup).
"""
import os
import re
import uuid
import shutil
import mimetypes
import functools
from io import BytesIO
from datetime import datetime, date

from flask import (Flask, render_template, request, redirect, url_for, send_file,
                   flash, jsonify, session, abort, Response)
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import text, inspect
from werkzeug.utils import secure_filename

# =============================================================================
#  CONFIGURATION  -  change values here (or via environment variables)
# =============================================================================
# >>> PORT: change 8084 -> 8083 here when you are ready (or set AICOE_PORT=8083)
PORT = int(os.environ.get('AICOE_PORT', 8084))
HOST = os.environ.get('AICOE_HOST', '0.0.0.0')

# Super admin(s): can manage users / access. Comma separated PS numbers.
SUPER_ADMINS = [p.strip() for p in os.environ.get('AICOE_SUPER_ADMINS', '20340595').split(',') if p.strip()]

# Login mode:
#   'ldap' (default) -> validates against the internal DirectoryService (same as before)
#   'dev'            -> ANY password accepted. ONLY for local testing - never in production.
AUTH_MODE = os.environ.get('AICOE_AUTH_MODE', 'ldap').lower()
LDAP_AUTH_URL = os.environ.get(
    'AICOE_LDAP_URL', 'https://vpwpdecom.ltdic.com/services/DirectoryService.asmx/getAuthentication')

# Internal employee directory (MSSQL) - used for name lookup / people search.
# Set AICOE_EMPLOYEE_DIRECTORY=0 to disable completely.
ENABLE_EMPLOYEE_DIRECTORY = os.environ.get('AICOE_EMPLOYEE_DIRECTORY', '1') == '1'
EXTERNAL_DB_URI = os.environ.get(
    'AICOE_EXTERNAL_DB_URI',
    r"mssql+pyodbc://web:bew@erpread.ltdic.com\in01_sqldic2k12/lnapppddb?driver=ODBC+Driver+17+for+SQL+Server")

SECRET_KEY = os.environ.get('AICOE_SECRET_KEY', 'aico-super-secret-2025-v2')
MAX_UPLOAD_MB = int(os.environ.get('AICOE_MAX_UPLOAD_MB', 200))

STATUSES = ['Not Started', 'Work in Progress', 'Under Development', 'Under UAT',
            'Awaiting', 'On Hold', 'Completed']
PRIORITIES = ['Critical', 'High', 'Medium', 'Low']
CATEGORIES = ['GEN AI', 'CV']
LOCATIONS = ['PEW', 'TLG', 'HZW', 'CBE', 'BLG', 'VZW', 'SHBD']
SOLUTION_TYPES = ['Agent', 'Application', 'Bot', 'Dashboard', 'Other']
ALLOWED_EXTENSIONS = {
    'png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg', 'pdf', 'ppt', 'pptx', 'doc', 'docx',
    'xls', 'xlsx', 'xlsm', 'csv', 'txt', 'md', 'json', 'log', 'mp4', 'webm', 'avi', 'mov',
    'mp3', 'wav', 'zip', 'rar', '7z', 'mpp', 'vsdx', 'odt', 'ods', 'odp', 'rtf', 'msg', 'eml'}
# =============================================================================

BASE_DIR = os.path.abspath(os.path.dirname(__file__))
DB_PATH = os.path.join(BASE_DIR, 'aico_tracker.db')
UPLOAD_ROOT = os.path.join(BASE_DIR, 'data', 'uploads')
PROJECT_UPLOADS = os.path.join(UPLOAD_ROOT, 'projects')
PLAN_UPLOADS = os.path.join(UPLOAD_ROOT, 'plans')
for _d in (PROJECT_UPLOADS, PLAN_UPLOADS):
    os.makedirs(_d, exist_ok=True)

app = Flask(__name__)
app.secret_key = SECRET_KEY
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///' + DB_PATH
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['MAX_CONTENT_LENGTH'] = MAX_UPLOAD_MB * 1024 * 1024
app.config['TEMPLATES_AUTO_RELOAD'] = True

db = SQLAlchemy(app)


# =============================================================================
#  MODELS
# =============================================================================
class AuthorizedUser(db.Model):
    """People who may edit (admin) or view (viewer). Super admins are configured above."""
    __tablename__ = 'authorized_users'
    id = db.Column(db.Integer, primary_key=True)
    ps_no = db.Column(db.String(20), unique=True, nullable=False)
    name = db.Column(db.String(150))
    role = db.Column(db.String(20), default='admin')      # admin | viewer
    added_by = db.Column(db.String(20))
    added_at = db.Column(db.DateTime, default=datetime.now)


class AppMeta(db.Model):
    __tablename__ = 'app_meta'
    key = db.Column(db.String(80), primary_key=True)
    value = db.Column(db.Text)


class Project(db.Model):
    __tablename__ = 'portfolio_projects'
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(255), nullable=False)
    category = db.Column(db.String(30), default='GEN AI')
    coordinator = db.Column(db.Text)
    tester = db.Column(db.Text)
    business_user = db.Column(db.Text)
    dept = db.Column(db.String(150))
    location = db.Column(db.String(60))
    solution_type = db.Column(db.String(60))        # Agent / Application / Bot / Dashboard / Other
    external_team = db.Column(db.Text)
    start_date = db.Column(db.Date)
    end_date = db.Column(db.Date)
    status = db.Column(db.String(40), default='Not Started')
    url = db.Column(db.String(600))
    git_url = db.Column(db.String(600))
    description = db.Column(db.Text)
    created_by = db.Column(db.String(30))
    created_at = db.Column(db.DateTime, default=datetime.now)
    updated_by = db.Column(db.String(30))
    updated_at = db.Column(db.DateTime, default=datetime.now)
    is_deleted = db.Column(db.Boolean, default=False, index=True)
    deleted_at = db.Column(db.DateTime)
    deleted_by = db.Column(db.String(30))

    tasks = db.relationship('Task', backref='project', lazy='select', cascade='all, delete-orphan')
    files = db.relationship('ProjectFile', backref='project', lazy='select', cascade='all, delete-orphan')


class Task(db.Model):
    __tablename__ = 'project_tasks'
    id = db.Column(db.Integer, primary_key=True)
    project_id = db.Column(db.Integer, db.ForeignKey('portfolio_projects.id'), nullable=False, index=True)
    name = db.Column(db.String(400), nullable=False)
    status = db.Column(db.String(40), default='Not Started')
    priority = db.Column(db.String(20))
    developer = db.Column(db.Text)
    tester = db.Column(db.Text)
    start_date = db.Column(db.Date)
    end_date = db.Column(db.Date)
    comments = db.Column(db.Text)
    plane_id = db.Column(db.String(80))
    created_by = db.Column(db.String(30))
    created_at = db.Column(db.DateTime, default=datetime.now)
    updated_by = db.Column(db.String(30))
    updated_at = db.Column(db.DateTime, default=datetime.now)
    is_deleted = db.Column(db.Boolean, default=False, index=True)
    deleted_at = db.Column(db.DateTime)
    deleted_by = db.Column(db.String(30))
    legacy_id = db.Column(db.Integer)              # id from the old 'projects' (activity) table


class ProjectFile(db.Model):
    __tablename__ = 'project_files'
    id = db.Column(db.Integer, primary_key=True)
    project_id = db.Column(db.Integer, db.ForeignKey('portfolio_projects.id'), nullable=False, index=True)
    original_name = db.Column(db.String(300))
    stored_path = db.Column(db.String(600))        # relative to BASE_DIR
    size = db.Column(db.Integer, default=0)
    uploaded_by = db.Column(db.String(30))
    uploaded_at = db.Column(db.DateTime, default=datetime.now)


class PlanFile(db.Model):
    __tablename__ = 'project_plan_files'
    id = db.Column(db.Integer, primary_key=True)
    ps_no = db.Column(db.String(20), index=True, nullable=False)
    owner_name = db.Column(db.String(150))
    title = db.Column(db.String(300))
    original_name = db.Column(db.String(300))
    stored_path = db.Column(db.String(600))
    size = db.Column(db.Integer, default=0)
    uploaded_at = db.Column(db.DateTime, default=datetime.now)


class Highlight(db.Model):
    __tablename__ = 'highlights'
    id = db.Column(db.Integer, primary_key=True)
    text = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


# =============================================================================
#  STARTUP: schema upgrade + legacy migration
# =============================================================================
def _add_missing_columns():
    """Upgrade old tables in-place (SQLite ALTER TABLE ADD COLUMN)."""
    insp = inspect(db.engine)
    if 'authorized_users' in insp.get_table_names():
        cols = {c['name'] for c in insp.get_columns('authorized_users')}
        wanted = {'name': 'VARCHAR(150)', 'role': "VARCHAR(20) DEFAULT 'admin'",
                  'added_by': 'VARCHAR(20)', 'added_at': 'DATETIME'}
        with db.engine.begin() as conn:
            for col, ddl in wanted.items():
                if col not in cols:
                    conn.execute(text(f'ALTER TABLE authorized_users ADD COLUMN {col} {ddl}'))
            conn.execute(text("UPDATE authorized_users SET role='admin' WHERE role IS NULL OR role=''"))


def get_meta(key, default=None):
    m = db.session.get(AppMeta, key)
    return m.value if m else default


def set_meta(key, value):
    m = db.session.get(AppMeta, key)
    if not m:
        m = AppMeta(key=key)
        db.session.add(m)
    m.value = str(value)
    db.session.commit()


def init_database():
    from legacy_migration import migrate_legacy_activities
    db.create_all()
    _add_missing_columns()
    for ps in SUPER_ADMINS:
        if not AuthorizedUser.query.filter_by(ps_no=ps).first():
            db.session.add(AuthorizedUser(ps_no=ps, role='admin', added_by='system'))
    db.session.commit()
    if get_meta('legacy_migrated') != '1':
        migrate_legacy_activities(db, DB_PATH, Project, Task, ProjectFile, set_meta)


# =============================================================================
#  HELPERS
# =============================================================================
def me():
    return session.get('user_id')


def is_super():
    return me() in SUPER_ADMINS


def user_record(ps=None):
    ps = ps or me()
    return AuthorizedUser.query.filter_by(ps_no=ps).first() if ps else None


def role():
    if is_super():
        return 'super'
    u = user_record()
    if u:
        return u.role or 'admin'
    return 'guest'           # logged in but not in list -> read only


def can_edit():
    return role() in ('super', 'admin')


def access_restricted():
    return get_meta('restrict_access', '0') == '1'


def has_access(ps):
    if ps in SUPER_ADMINS or not access_restricted():
        return True
    return AuthorizedUser.query.filter_by(ps_no=ps).first() is not None


def login_required(f):
    @functools.wraps(f)
    def wrapper(*args, **kwargs):
        if 'user_id' not in session:
            if request.path.startswith('/api/'):
                return jsonify(error='Session expired. Please log in again.'), 401
            return redirect(url_for('login', next=request.path))
        return f(*args, **kwargs)
    return wrapper


def editor_required(f):
    @functools.wraps(f)
    def wrapper(*args, **kwargs):
        if not can_edit():
            if request.path.startswith('/api/'):
                return jsonify(error='You do not have edit rights.'), 403
            flash('You do not have edit rights.', 'error')
            return redirect(url_for('dashboard'))
        return f(*args, **kwargs)
    return wrapper


def super_required(f):
    @functools.wraps(f)
    def wrapper(*args, **kwargs):
        if not is_super():
            if request.path.startswith('/api/'):
                return jsonify(error='Only the super admin can do this.'), 403
            abort(403)
        return f(*args, **kwargs)
    return wrapper


@app.before_request
def _csrf_guard():
    # JSON APIs that change data must come from our own JS (custom header) - simple CSRF guard.
    if request.path.startswith('/api/') and request.method in ('POST', 'PUT', 'PATCH', 'DELETE'):
        if request.headers.get('X-Requested-With') != 'ProjectNest':
            return jsonify(error='Bad request origin'), 400


@app.context_processor
def _inject():
    return dict(me=me(), my_name=session.get('user_name') or me(), my_role=role() if me() else None,
                can_edit=can_edit() if me() else False, is_super=is_super() if me() else False,
                app_version='2.0')


def parse_date(val):
    if val is None or val == '':
        return None
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, date):
        return val
    s = str(val).strip()
    for fmt in ('%Y-%m-%d', '%d-%m-%Y', '%d/%m/%Y', '%m/%d/%Y', '%d-%b-%Y', '%d-%b-%y', '%Y/%m/%d',
                '%Y-%m-%d %H:%M:%S'):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return None


def clean(v, maxlen=None):
    if v is None:
        return None
    s = str(v).strip()
    if s.lower() in ('', 'none', 'nan', 'null'):
        return None
    return s[:maxlen] if maxlen else s


def iso(d):
    return d.isoformat() if d else None


def dt_str(d):
    return d.strftime('%Y-%m-%d %H:%M') if d else None


def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def save_upload(fs, folder):
    """Save a werkzeug FileStorage under folder with a unique name. Returns (rel_path, size)."""
    original = fs.filename or 'file'
    safe = secure_filename(original) or 'file'
    os.makedirs(folder, exist_ok=True)
    stored = f"{uuid.uuid4().hex[:10]}_{safe}"
    full = os.path.join(folder, stored)
    fs.save(full)
    return os.path.relpath(full, BASE_DIR).replace('\\', '/'), os.path.getsize(full)


def abs_path(rel):
    rel = (rel or '').lstrip('/').replace('\\', '/')
    full = os.path.realpath(os.path.join(BASE_DIR, rel))
    if not full.startswith(os.path.realpath(BASE_DIR) + os.sep):
        abort(404)
    return full


def file_ext(name):
    return name.rsplit('.', 1)[-1].lower() if name and '.' in name else ''


def remove_file(rel):
    try:
        p = abs_path(rel)
        if os.path.isfile(p):
            os.remove(p)
    except Exception as e:  # pragma: no cover
        print('File remove error:', e)


# ---------- Employee directory (internal MSSQL, optional) ----------
_ext_engine = None


def _directory_engine():
    global _ext_engine
    if not ENABLE_EMPLOYEE_DIRECTORY:
        return None
    if _ext_engine is None:
        try:
            from sqlalchemy import create_engine
            _ext_engine = create_engine(EXTERNAL_DB_URI, connect_args={'timeout': 5}, pool_pre_ping=True)
        except Exception as e:
            print('Employee directory unavailable:', e)
            _ext_engine = False
    return _ext_engine or None


def directory_search(q, limit=20):
    eng = _directory_engine()
    if not eng:
        return []
    try:
        with eng.connect() as conn:
            rows = conn.execute(text(
                "SELECT TOP 30 t_psno, t_name FROM tltcom001185 "
                "WHERE t_psno LIKE :q OR t_name LIKE :q ORDER BY t_name"), {'q': f'%{q}%'})
            return [{'psno': str(r[0]).strip(), 'name': str(r[1]).strip()} for r in rows][:limit]
    except Exception as e:
        print('Directory search error:', e)
        return []


def directory_name(ps):
    eng = _directory_engine()
    if not eng:
        return None
    try:
        with eng.connect() as conn:
            r = conn.execute(text("SELECT TOP 1 t_name FROM tltcom001185 WHERE t_psno = :p"), {'p': ps}).fetchone()
            return str(r[0]).strip().title() if r and r[0] else None
    except Exception as e:
        print('Directory name error:', e)
        return None


def display_name(ps):
    u = user_record(ps)
    if u and u.name:
        return u.name
    return None


# =============================================================================
#  SERIALIZERS
# =============================================================================
def task_dict(t):
    return dict(id=t.id, project_id=t.project_id, name=t.name, status=t.status or 'Not Started',
                priority=t.priority, developer=t.developer, tester=t.tester,
                start_date=iso(t.start_date), end_date=iso(t.end_date), comments=t.comments,
                plane_id=t.plane_id, created_by=t.created_by, created_at=dt_str(t.created_at),
                updated_by=t.updated_by, updated_at=dt_str(t.updated_at))


def file_dict(f, kind='project'):
    return dict(id=f.id, name=f.original_name, size=f.size or 0, ext=file_ext(f.original_name),
                uploaded_by=getattr(f, 'uploaded_by', None) or getattr(f, 'ps_no', None),
                uploaded_at=dt_str(f.uploaded_at),
                view_url=url_for('file_view', kind=kind, fid=f.id),
                raw_url=url_for('file_raw', kind=kind, fid=f.id),
                download_url=url_for('file_download', kind=kind, fid=f.id))


def project_dict(p, include_tasks=True):
    d = dict(id=p.id, name=p.name, category=p.category, coordinator=p.coordinator, tester=p.tester,
             business_user=p.business_user, dept=p.dept, location=p.location,
             solution_type=p.solution_type, external_team=p.external_team,
             start_date=iso(p.start_date), end_date=iso(p.end_date), status=p.status or 'Not Started',
             url=p.url, git_url=p.git_url, description=p.description,
             created_by=p.created_by, created_at=dt_str(p.created_at),
             updated_by=p.updated_by, updated_at=dt_str(p.updated_at),
             files=[file_dict(f) for f in sorted(p.files, key=lambda x: x.id)])
    if include_tasks:
        d['tasks'] = [task_dict(t) for t in sorted(p.tasks, key=lambda x: (x.start_date or date.max, x.id))
                      if not t.is_deleted]
    return d


PROJECT_FIELDS = ['name', 'category', 'coordinator', 'tester', 'business_user', 'dept', 'location',
                  'solution_type', 'external_team', 'status', 'url', 'git_url', 'description']
TASK_FIELDS = ['name', 'status', 'priority', 'developer', 'tester', 'comments', 'plane_id']


def apply_fields(obj, data, fields, date_fields=('start_date', 'end_date')):
    for f in fields:
        if f in data:
            setattr(obj, f, clean(data.get(f)))
    for f in date_fields:
        if f in data:
            setattr(obj, f, parse_date(data.get(f)))


# =============================================================================
#  AUTH ROUTES
# =============================================================================
@app.route('/')
def home():
    return redirect(url_for('dashboard') if me() else url_for('login'))


def ldap_authenticate(uid, pwd):
    """Same logic as the original application (internal DirectoryService)."""
    import requests
    import urllib3
    import xml.etree.ElementTree as ET
    urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
    s = requests.Session()
    s.trust_env = False                      # bypass system proxy settings
    resp = s.get(LDAP_AUTH_URL, params={'uid': uid, 'pwd': pwd}, timeout=30, verify=False)
    root = ET.fromstring(resp.content)
    el = next((e for e in root.iter() if e.tag.endswith('boolean')), None)
    return el is not None and (el.text or '').strip().lower() == 'true'


@app.route('/login', methods=['GET', 'POST'])
def login():
    if request.method == 'POST':
        uid = request.form.get('username', '').strip()
        pwd = request.form.get('password', '').strip()
        if not uid or not pwd:
            return render_template('login.html', error='Please enter both PS Number and Password', uid=uid)
        try:
            ok = True if AUTH_MODE == 'dev' else ldap_authenticate(uid, pwd)
        except Exception as e:
            print('Authentication Error:', e)
            return render_template('login.html', error=f'Authentication service error: {e}', uid=uid)
        if not ok:
            return render_template('login.html', error='Wrong PS Number or Password', uid=uid)
        if not has_access(uid):
            return render_template('login.html', uid=uid,
                                   error='You are authenticated but do not have access to ProjectNest. '
                                         'Please contact the AICoE admin.')
        session.clear()
        session['user_id'] = uid
        name = display_name(uid)
        if not name:
            name = directory_name(uid)
            u = user_record(uid)
            if u and name:
                u.name = name
                db.session.commit()
        session['user_name'] = name or uid
        session.permanent = True
        return redirect(url_for('splash'))
    if me():
        return redirect(url_for('dashboard'))
    return render_template('login.html', error=None, uid='')


@app.route('/splash')
@login_required
def splash():
    return render_template('splash.html')


@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for('login'))


# =============================================================================
#  PAGES
# =============================================================================
def page_ctx(active):
    return dict(active=active, statuses=STATUSES, priorities=PRIORITIES, categories=CATEGORIES,
                locations=LOCATIONS, solution_types=SOLUTION_TYPES)


@app.route('/dashboard')
@login_required
def dashboard():
    return render_template('dashboard.html', **page_ctx('dashboard'))


@app.route('/tracker')
@login_required
def tracker():
    return render_template('tracker.html', **page_ctx('tracker'))


@app.route('/highlights')
@login_required
def highlights():
    hl = Highlight.query.order_by(Highlight.created_at.desc()).all()
    return render_template('highlights.html', highlights=hl, **page_ctx('highlights'))


@app.route('/recycle-bin')
@login_required
@editor_required
def recycle_bin():
    return render_template('recycle.html', **page_ctx('recycle'))


@app.route('/access')
@login_required
@super_required
def access_page():
    return render_template('users.html', super_admins=SUPER_ADMINS, **page_ctx('access'))


# =============================================================================
#  PORTFOLIO API
# =============================================================================
@app.route('/api/portfolio')
@login_required
def api_portfolio():
    projects = Project.query.filter_by(is_deleted=False).order_by(Project.name).all()
    return jsonify(
        today=date.today().isoformat(),
        me=dict(ps=me(), name=session.get('user_name') or me(), role=role(), can_edit=can_edit(),
                is_super=is_super()),
        lists=dict(statuses=STATUSES, priorities=PRIORITIES, categories=CATEGORIES,
                   locations=LOCATIONS, solution_types=SOLUTION_TYPES),
        projects=[project_dict(p) for p in projects])


@app.route('/api/projects', methods=['POST'])
@login_required
@editor_required
def api_project_create():
    data = request.form if request.form else (request.get_json(silent=True) or {})
    name = clean(data.get('name'), 255)
    if not name:
        return jsonify(error='Project name is required'), 400
    dup = Project.query.filter(db.func.lower(Project.name) == name.lower(), Project.is_deleted.is_(False)).first()
    if dup:
        return jsonify(error=f'A project named "{dup.name}" already exists.'), 409
    p = Project(created_by=me(), updated_by=me())
    apply_fields(p, data, PROJECT_FIELDS)
    p.name = name
    p.category = p.category or 'GEN AI'
    p.status = p.status or 'Not Started'
    db.session.add(p)
    db.session.flush()
    _save_project_files(p)
    db.session.commit()
    return jsonify(ok=True, project=project_dict(p))


def _save_project_files(p):
    saved = 0
    for fs in request.files.getlist('attachments'):
        if fs and fs.filename:
            if not allowed_file(fs.filename):
                continue
            rel, size = save_upload(fs, os.path.join(PROJECT_UPLOADS, str(p.id)))
            db.session.add(ProjectFile(project_id=p.id, original_name=fs.filename, stored_path=rel,
                                       size=size, uploaded_by=me()))
            saved += 1
    return saved


@app.route('/api/projects/<int:pid>', methods=['PUT', 'POST'])
@login_required
@editor_required
def api_project_update(pid):
    p = Project.query.get_or_404(pid)
    data = request.form if request.form else (request.get_json(silent=True) or {})
    if 'name' in data and not clean(data.get('name')):
        return jsonify(error='Project name is required'), 400
    apply_fields(p, data, PROJECT_FIELDS)
    p.updated_by, p.updated_at = me(), datetime.now()
    _save_project_files(p)
    db.session.commit()
    return jsonify(ok=True, project=project_dict(p))


@app.route('/api/projects/<int:pid>', methods=['DELETE'])
@login_required
@editor_required
def api_project_delete(pid):
    p = Project.query.get_or_404(pid)
    p.is_deleted, p.deleted_at, p.deleted_by = True, datetime.now(), me()
    db.session.commit()
    return jsonify(ok=True)


@app.route('/api/projects/<int:pid>/files', methods=['POST'])
@login_required
@editor_required
def api_project_files(pid):
    p = Project.query.get_or_404(pid)
    n = _save_project_files(p)
    db.session.commit()
    return jsonify(ok=True, saved=n, project=project_dict(p))


@app.route('/api/files/<int:fid>', methods=['DELETE'])
@login_required
@editor_required
def api_project_file_delete(fid):
    f = ProjectFile.query.get_or_404(fid)
    pid = f.project_id
    if f.stored_path and not f.stored_path.startswith('static/uploads/'):
        remove_file(f.stored_path)
    db.session.delete(f)
    db.session.commit()
    return jsonify(ok=True, project=project_dict(db.session.get(Project, pid)))


@app.route('/api/projects/<int:pid>/tasks', methods=['POST'])
@login_required
@editor_required
def api_task_create(pid):
    p = Project.query.get_or_404(pid)
    data = request.get_json(silent=True) or request.form
    if not clean(data.get('name')):
        return jsonify(error='Task name is required'), 400
    t = Task(project_id=p.id, created_by=me(), updated_by=me())
    apply_fields(t, data, TASK_FIELDS)
    t.status = t.status or 'Not Started'
    db.session.add(t)
    p.updated_by, p.updated_at = me(), datetime.now()
    db.session.commit()
    return jsonify(ok=True, task=task_dict(t))


@app.route('/api/tasks/<int:tid>', methods=['PUT', 'PATCH'])
@login_required
@editor_required
def api_task_update(tid):
    t = Task.query.get_or_404(tid)
    data = request.get_json(silent=True) or request.form
    if 'name' in data and not clean(data.get('name')):
        return jsonify(error='Task name is required'), 400
    if 'project_id' in data and data.get('project_id'):
        target = db.session.get(Project, int(data.get('project_id')))
        if target and not target.is_deleted:
            t.project_id = target.id
    apply_fields(t, data, TASK_FIELDS)
    t.updated_by, t.updated_at = me(), datetime.now()
    db.session.commit()
    return jsonify(ok=True, task=task_dict(t))


@app.route('/api/tasks/<int:tid>', methods=['DELETE'])
@login_required
@editor_required
def api_task_delete(tid):
    t = Task.query.get_or_404(tid)
    t.is_deleted, t.deleted_at, t.deleted_by = True, datetime.now(), me()
    db.session.commit()
    return jsonify(ok=True)


@app.route('/api/people')
@login_required
def api_people():
    """Name suggestions: people already used in the tracker + internal directory."""
    q = (request.args.get('q') or '').strip()
    names = {}

    def add(raw, src='tracker', ps=None):
        for part in re.split(r'[,/&;]| and ', raw or ''):
            n = part.strip()
            if len(n) > 1:
                names.setdefault(n.lower(), dict(name=n, psno=ps, source=src))

    for p in Project.query.filter_by(is_deleted=False).all():
        add(p.coordinator)
        add(p.tester)
        for t in p.tasks:
            if not t.is_deleted:
                add(t.developer)
                add(t.tester)
    for u in AuthorizedUser.query.all():
        if u.name:
            add(u.name, 'users', u.ps_no)
    res = [v for v in names.values() if not q or q.lower() in v['name'].lower() or (v['psno'] or '').startswith(q)]
    res.sort(key=lambda x: (not x['name'].lower().startswith(q.lower()), x['name'].lower()))
    res = res[:15]
    if len(q) >= 2:
        seen = {r['name'].lower() for r in res}
        for r in directory_search(q):
            nm = r['name'].title()
            if nm.lower() not in seen:
                res.append(dict(name=nm, psno=r['psno'], source='directory'))
    return jsonify(res[:30])


# Old route name kept so any bookmarked integration still works
@app.route('/search_developers')
@login_required
def search_developers():
    return jsonify([{'psno': r.get('psno'), 'name': r['name']} for r in api_people().get_json()])


# =============================================================================
#  RECYCLE BIN API (admins)
# =============================================================================
@app.route('/api/recycle')
@login_required
@editor_required
def api_recycle():
    items = []
    for p in Project.query.filter_by(is_deleted=True).all():
        items.append(dict(type='project', id=p.id, name=p.name, project=p.name, category=p.category,
                          status=p.status, owner=p.coordinator,
                          extra=f"{len([t for t in p.tasks if not t.is_deleted])} task(s)",
                          deleted_by=p.deleted_by, deleted_by_name=display_name(p.deleted_by),
                          deleted_at=dt_str(p.deleted_at)))
    for t in Task.query.filter_by(is_deleted=True).all():
        items.append(dict(type='task', id=t.id, name=t.name, project=t.project.name if t.project else '-',
                          category=t.project.category if t.project else None, status=t.status,
                          owner=t.developer, extra=('Project also deleted' if t.project and t.project.is_deleted else ''),
                          deleted_by=t.deleted_by, deleted_by_name=display_name(t.deleted_by),
                          deleted_at=dt_str(t.deleted_at)))
    items.sort(key=lambda x: x['deleted_at'] or '', reverse=True)
    return jsonify(items=items, can_purge=is_super())


@app.route('/api/recycle/<kind>/<int:rid>/restore', methods=['POST'])
@login_required
@editor_required
def api_recycle_restore(kind, rid):
    if kind == 'project':
        obj = Project.query.get_or_404(rid)
    elif kind == 'task':
        obj = Task.query.get_or_404(rid)
        if obj.project and obj.project.is_deleted:
            return jsonify(error=f'Restore the project "{obj.project.name}" first.'), 409
    else:
        abort(404)
    obj.is_deleted, obj.deleted_at, obj.deleted_by = False, None, None
    obj.updated_by, obj.updated_at = me(), datetime.now()
    db.session.commit()
    return jsonify(ok=True)


@app.route('/api/recycle/<kind>/<int:rid>', methods=['DELETE'])
@login_required
@super_required
def api_recycle_purge(kind, rid):
    if kind == 'project':
        p = Project.query.get_or_404(rid)
        for f in p.files:
            if f.stored_path and not f.stored_path.startswith('static/uploads/'):
                remove_file(f.stored_path)
        db.session.delete(p)
    elif kind == 'task':
        db.session.delete(Task.query.get_or_404(rid))
    else:
        abort(404)
    db.session.commit()
    return jsonify(ok=True)


# =============================================================================
#  ACCESS MANAGEMENT API (super admin only)
# =============================================================================
def user_dict(u):
    return dict(id=u.id, ps_no=u.ps_no, name=u.name, role=u.role or 'admin', added_by=u.added_by,
                added_at=dt_str(u.added_at), is_super=u.ps_no in SUPER_ADMINS)


@app.route('/api/users')
@login_required
@super_required
def api_users():
    users = AuthorizedUser.query.order_by(AuthorizedUser.ps_no).all()
    return jsonify(users=[user_dict(u) for u in users], restrict_access=access_restricted())


@app.route('/api/users', methods=['POST'])
@login_required
@super_required
def api_users_add():
    data = request.get_json(silent=True) or {}
    role_val = data.get('role') if data.get('role') in ('admin', 'viewer') else 'admin'
    raw = data.get('ps_list') or data.get('ps_no') or ''
    ps_list = [p for p in re.split(r'[\s,;]+', str(raw)) if p]
    name = clean(data.get('name'), 150)
    added, skipped, invalid = [], [], []
    for ps in ps_list:
        if not re.fullmatch(r'[A-Za-z0-9_-]{3,20}', ps):
            invalid.append(ps)
            continue
        if AuthorizedUser.query.filter_by(ps_no=ps).first():
            skipped.append(ps)
            continue
        nm = name if (name and len(ps_list) == 1) else None
        db.session.add(AuthorizedUser(ps_no=ps, name=nm or directory_name(ps), role=role_val,
                                      added_by=me(), added_at=datetime.now()))
        added.append(ps)
    db.session.commit()
    return jsonify(ok=True, added=added, skipped=skipped, invalid=invalid)


@app.route('/api/users/<int:uid>', methods=['PUT'])
@login_required
@super_required
def api_users_update(uid):
    u = AuthorizedUser.query.get_or_404(uid)
    data = request.get_json(silent=True) or {}
    if 'name' in data:
        u.name = clean(data.get('name'), 150)
    if data.get('role') in ('admin', 'viewer') and u.ps_no not in SUPER_ADMINS:
        u.role = data['role']
    db.session.commit()
    return jsonify(ok=True, user=user_dict(u))


@app.route('/api/users/<int:uid>', methods=['DELETE'])
@login_required
@super_required
def api_users_delete(uid):
    u = AuthorizedUser.query.get_or_404(uid)
    if u.ps_no in SUPER_ADMINS:
        return jsonify(error='The super admin cannot be removed.'), 400
    db.session.delete(u)
    db.session.commit()
    return jsonify(ok=True)


@app.route('/api/settings', methods=['POST'])
@login_required
@super_required
def api_settings():
    data = request.get_json(silent=True) or {}
    if 'restrict_access' in data:
        set_meta('restrict_access', '1' if data['restrict_access'] else '0')
    return jsonify(ok=True, restrict_access=access_restricted())


# =============================================================================
#  KEY HIGHLIGHTS (unchanged behaviour)
# =============================================================================
@app.route('/add_highlight', methods=['POST'])
@login_required
@editor_required
def add_highlight():
    txt = request.form.get('text', '').strip()
    if txt:
        db.session.add(Highlight(text=txt))
        db.session.commit()
        flash('Highlight added!', 'success')
    return redirect(url_for('highlights'))


@app.route('/delete_highlight/<int:id>', methods=['GET', 'POST'])
@login_required
@editor_required
def delete_highlight(id):
    h = Highlight.query.get_or_404(id)
    db.session.delete(h)
    db.session.commit()
    flash('Highlight deleted', 'success')
    return redirect(url_for('highlights'))


# =============================================================================
#  PROJECT PLANS (member-wise attachments on the Key Highlights page)
# =============================================================================
@app.route('/api/plans')
@login_required
def api_plans():
    files = PlanFile.query.order_by(PlanFile.uploaded_at.desc()).all()
    members = {}
    for f in files:
        m = members.setdefault(f.ps_no, dict(ps_no=f.ps_no, name=display_name(f.ps_no) or f.owner_name or f.ps_no,
                                             files=[], last=None))
        d = file_dict(f, 'plan')
        d['title'] = f.title
        d['can_delete'] = (f.ps_no == me()) or is_super()
        m['files'].append(d)
        m['last'] = max(m['last'] or '', d['uploaded_at'] or '')
    out = sorted(members.values(), key=lambda m: m['last'] or '', reverse=True)
    return jsonify(members=out, me=me(), can_upload=can_edit())


@app.route('/api/plans', methods=['POST'])
@login_required
@editor_required
def api_plans_upload():
    title = clean(request.form.get('title'), 300)
    saved, rejected = 0, []
    for fs in request.files.getlist('files'):
        if not fs or not fs.filename:
            continue
        if not allowed_file(fs.filename):
            rejected.append(fs.filename)
            continue
        rel, size = save_upload(fs, os.path.join(PLAN_UPLOADS, secure_filename(me()) or 'user'))
        db.session.add(PlanFile(ps_no=me(), owner_name=session.get('user_name'), title=title,
                                original_name=fs.filename, stored_path=rel, size=size))
        saved += 1
    db.session.commit()
    if not saved:
        return jsonify(error='No supported files were uploaded.' + (f" Rejected: {', '.join(rejected)}" if rejected else '')), 400
    return jsonify(ok=True, saved=saved, rejected=rejected)


@app.route('/api/plans/<int:fid>', methods=['DELETE'])
@login_required
def api_plans_delete(fid):
    f = PlanFile.query.get_or_404(fid)
    if f.ps_no != me() and not is_super():
        return jsonify(error='You can only delete your own files.'), 403
    remove_file(f.stored_path)
    db.session.delete(f)
    db.session.commit()
    return jsonify(ok=True)


# =============================================================================
#  FILE SERVING + IN-APP PREVIEW (offline: docx / xlsx / pptx / pdf / images / video / text)
# =============================================================================
def _get_file(kind, fid):
    if kind == 'project':
        f = ProjectFile.query.get_or_404(fid)
    elif kind == 'plan':
        f = PlanFile.query.get_or_404(fid)
    else:
        abort(404)
    path = abs_path(f.stored_path)
    if not os.path.isfile(path):
        abort(404)
    return f, path


@app.route('/files/<kind>/<int:fid>/raw')
@login_required
def file_raw(kind, fid):
    f, path = _get_file(kind, fid)
    mime = mimetypes.guess_type(f.original_name)[0] or 'application/octet-stream'
    return send_file(path, mimetype=mime, as_attachment=False, download_name=f.original_name, conditional=True)


@app.route('/files/<kind>/<int:fid>/download')
@login_required
def file_download(kind, fid):
    f, path = _get_file(kind, fid)
    return send_file(path, as_attachment=True, download_name=f.original_name, conditional=True)


@app.route('/files/<kind>/<int:fid>/view')
@login_required
def file_view(kind, fid):
    from previews import build_preview
    f, path = _get_file(kind, fid)
    preview = build_preview(path, f.original_name)
    return render_template('preview.html', f=f, preview=preview,
                           raw_url=url_for('file_raw', kind=kind, fid=fid),
                           download_url=url_for('file_download', kind=kind, fid=fid))


# =============================================================================
#  EXCEL EXPORT / IMPORT
# =============================================================================
@app.route('/export')
@login_required
def export():
    from excel_io import build_export
    ids = request.args.get('ids')
    q = Project.query.filter_by(is_deleted=False)
    if ids:
        id_list = [int(x) for x in ids.split(',') if x.isdigit()]
        q = q.filter(Project.id.in_(id_list))
    projects = q.order_by(Project.name).all()
    buf = build_export(projects, date.today())
    fname = f"AICoE_ProjectNest_{date.today():%Y%m%d}.xlsx"
    return send_file(buf, as_attachment=True, download_name=fname,
                     mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')


@app.route('/import_template')
@login_required
def import_template():
    from excel_io import build_template
    return send_file(build_template(STATUSES, PRIORITIES, CATEGORIES, LOCATIONS, SOLUTION_TYPES),
                     as_attachment=True, download_name='ProjectNest_Import_Template.xlsx',
                     mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')


@app.route('/api/import', methods=['POST'])
@login_required
@editor_required
def api_import():
    from excel_io import import_workbook
    fs = request.files.get('excel_file')
    if not fs or not fs.filename or not fs.filename.lower().endswith(('.xlsx', '.xlsm')):
        return jsonify(error='Please upload an .xlsx file (use the template).'), 400
    try:
        result = import_workbook(BytesIO(fs.read()), db, Project, Task, me(), parse_date, clean)
        db.session.commit()
        return jsonify(ok=True, **result)
    except Exception as e:
        db.session.rollback()
        return jsonify(error=f'Import failed: {e}'), 400


# =============================================================================
#  ERRORS
# =============================================================================
@app.errorhandler(413)
def too_large(e):
    msg = f'File too large. Maximum upload size is {MAX_UPLOAD_MB} MB.'
    if request.path.startswith('/api/'):
        return jsonify(error=msg), 413
    flash(msg, 'error')
    return redirect(request.referrer or url_for('dashboard'))


@app.errorhandler(403)
def forbidden(e):
    if request.path.startswith('/api/'):
        return jsonify(error='Forbidden'), 403
    return render_template('error.html', code=403, message='You do not have permission to open this page.',
                           **page_ctx('')), 403


@app.errorhandler(404)
def not_found(e):
    if request.path.startswith('/api/'):
        return jsonify(error='Not found'), 404
    return render_template('error.html', code=404, message='The page or file you requested was not found.',
                           **page_ctx('')), 404


with app.app_context():
    init_database()


if __name__ == '__main__':
    print(f'AICoE ProjectNest running on http://{HOST}:{PORT}  (auth mode: {AUTH_MODE})')
    app.run(host=HOST, port=PORT, debug=False, threaded=True)
