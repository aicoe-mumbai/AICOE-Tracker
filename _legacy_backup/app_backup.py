from flask import Flask, render_template, request, redirect, url_for, send_file, flash, jsonify, session
from flask_sqlalchemy import SQLAlchemy
from datetime import datetime, date
from sqlalchemy import create_engine, text
import pandas as pd
from openpyxl.styles import PatternFill, Font
import os
from werkzeug.utils import secure_filename
import requests
import xml.etree.ElementTree as ET
import urllib3
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

app = Flask(__name__)
app.secret_key = 'aico-super-secret-2025'

BASE_DIR = os.path.abspath(os.path.dirname(__file__))
UPLOAD_FOLDER = os.path.join(BASE_DIR, 'static', 'uploads', 'projects')
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///' + os.path.join(BASE_DIR, 'aico_tracker.db')
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER
app.config['MAX_CONTENT_LENGTH'] = 50 * 1024 * 1024

ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'gif', 'pdf', 'ppt', 'pptx', 'mp4', 'avi', 'mov',
                      'doc', 'docx', 'xlsx', 'xls', 'zip', 'rar'}

db = SQLAlchemy(app)

EXTERNAL_DB_URI = (
    "mssql+pymssql://web:bew@erpread.ltdic.com\in01_sqldic2k12/lnapppddb"
)

# ==================== MODELS ====================
class Project(db.Model):
    __tablename__ = 'projects'
    id = db.Column(db.Integer, primary_key=True)
    category = db.Column(db.String(50), nullable=False, default='GEN AI')  # GEN AI | CV
    project_name = db.Column(db.String(255), nullable=False)
    activity_name = db.Column(db.String(255))  # each row = one activity under a project
    developer = db.Column(db.Text)
    external_team = db.Column(db.Text)  # External Team Members
    agent_application = db.Column(db.String(150))
    dept = db.Column(db.String(100))
    status = db.Column(db.String(50), default='Not Started')
    location = db.Column(db.String(100))
    priority = db.Column(db.String(20))
    user = db.Column(db.String(150))  # Business User
    start_date = db.Column(db.Date)
    end_date = db.Column(db.Date)
    comments = db.Column(db.Text)
    url = db.Column(db.String(500))
    attachment_path = db.Column(db.String(500))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    def to_dict(self):
        return {
            'id': self.id,
            'category': self.category,
            'project_name': self.project_name,
            'activity_name': self.activity_name,
            'developer': self.developer,
            'external_team': self.external_team,
            'agent_application': self.agent_application,
            'dept': self.dept,
            'status': self.status,
            'location': self.location,
            'priority': self.priority,
            'user': self.user,
            'start_date': self.start_date.isoformat() if self.start_date else None,
            'end_date': self.end_date.isoformat() if self.end_date else None,
            'comments': self.comments,
            'url': self.url,
            'attachment_path': self.attachment_path,
            'is_overdue': self.is_overdue()
        }

    def is_overdue(self):
        if not self.end_date:
            return False
        s = (self.status or '').strip().lower()
        if s in ('completed', 'complete', 'on hold', 'hold'):
            return False
        return self.end_date < date.today()


class Highlight(db.Model):
    __tablename__ = 'highlights'
    id = db.Column(db.Integer, primary_key=True)
    text = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class AuthorizedUser(db.Model):
    __tablename__ = 'authorized_users'
    id = db.Column(db.Integer, primary_key=True)
    ps_no = db.Column(db.String(20), unique=True, nullable=False)


with app.app_context():
    db.create_all()
    if not AuthorizedUser.query.filter_by(ps_no='20340595').first():
        db.session.add(AuthorizedUser(ps_no='20340595'))
        db.session.commit()
        print("Authorized PS No added: 20340595")


def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def login_required(f):
    def wrapper(*args, **kwargs):
        if 'user_id' not in session:
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    wrapper.__name__ = f.__name__
    return wrapper


def is_authorized():
    return AuthorizedUser.query.filter_by(ps_no=session.get('user_id')).first() is not None


def parse_date(val):
    if not val:
        return None
    try:
        return datetime.strptime(val, '%Y-%m-%d').date()
    except Exception:
        return None


# ==================== AUTH ====================
@app.route('/')
def home():
    return redirect(url_for('login'))


@app.route('/login', methods=['GET', 'POST'])
def login():
    if request.method == 'POST':
        uid = request.form.get('username', '').strip()
        pwd = request.form.get('password', '').strip()

        if not uid or not pwd:
            return render_template(
                'login.html',
                error="Please enter both Employee ID and Password"
            )

        try:
            url = "https://vpwpdecom.ltdic.com/services/DirectoryService.asmx/getAuthentication"

            params = {
                "uid": uid,
                "pwd": pwd
            }

            # Bypass system proxy settings
            s = requests.Session()
            s.trust_env = False

            response = s.get(
                url,
                params=params,
                timeout=30,
                verify=False
            )

            root = ET.fromstring(response.content)

            boolean_elem = next(
                (e for e in root.iter() if e.tag.endswith('boolean')),
                None
            )

            auth_status = (
                boolean_elem is not None and
                (boolean_elem.text or '').strip().lower() == 'true'
            )

            if auth_status:
                session['user_id'] = uid
                return redirect(url_for('splash'))
            else:
                return render_template(
                    'login.html',
                    error="Wrong ID or Password"
                )

        except Exception as e:
            print("Authentication Error:", str(e))
            return render_template(
                'login.html',
                error=f"Authentication error: {str(e)}"
            )

    return render_template('login.html', error=None)


@app.route('/splash')
def splash():
    if 'user_id' not in session:
        return redirect(url_for('login'))
    return render_template('splash.html')


@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for('login'))


# ==================== DASHBOARD ====================
@app.route('/dashboard')
@login_required
def dashboard():
    return render_template('dashboard.html', is_authorized=is_authorized())


@app.route('/dashboard-data')
@login_required
def dashboard_data():
    category = request.args.get('category', '').strip()
    location = request.args.get('location', '').strip()
    developer = request.args.get('developer', '').strip()

    query = Project.query
    if category:
        query = query.filter(Project.category == category)
    if location:
        query = query.filter(Project.location == location)
    if developer:
        query = query.filter(Project.developer.ilike(f'%{developer}%'))

    projects = query.all()
    total = len(projects)

    status_map = {}
    for p in projects:
        s = (p.status or 'Unknown').strip().lower()
        status_map[s] = status_map.get(s, 0) + 1

    def cnt(*keys):
        return sum(status_map.get(k, 0) for k in keys)

    in_progress = cnt('in progress', 'inprogress', 'work in progress', 'under development')
    under_uat = cnt('under uat', 'uat', 'uatuser')
    awaiting = cnt('awaiting', 'awaiting user response', 'waiting for user confirmation', 'hold', 'on hold')
    completed = cnt('completed', 'complete')
    not_started = cnt('not started', 'notstarted')

    status_distribution = [
        {'status': 'Not Started', 'count': not_started},
        {'status': 'In Progress / Under Dev', 'count': in_progress},
        {'status': 'Under UAT', 'count': under_uat},
        {'status': 'Awaiting / Hold', 'count': awaiting},
        {'status': 'Completed', 'count': completed},
    ]

    # Category split
    cat_counts = {'GEN AI': 0, 'CV': 0}
    for p in projects:
        c = (p.category or 'GEN AI').strip()
        if c in cat_counts:
            cat_counts[c] += 1
        else:
            cat_counts[c] = cat_counts.get(c, 0) + 1

    # Developer load
    dev_stats = {}
    for p in projects:
        devs = [d.strip() for d in (p.developer or 'Unassigned').split(',') if d.strip()]
        for dev in devs:
            if dev not in dev_stats:
                dev_stats[dev] = {'total': 0, 'active': 0}
            dev_stats[dev]['total'] += 1
            s = (p.status or '').lower()
            if s not in ('completed', 'complete'):
                dev_stats[dev]['active'] += 1

    developer_load = [
        {'developer': k, 'total': v['total'], 'active': v['active']}
        for k, v in sorted(dev_stats.items(), key=lambda x: x[1]['active'], reverse=True)
    ]

    app_bot = {}
    for p in projects:
        key = p.agent_application or 'Unknown'
        app_bot[key] = app_bot.get(key, 0) + 1

    # Overdue items
    overdue = []
    for p in projects:
        if p.is_overdue():
            overdue.append({
                'id': p.id,
                'project_name': p.project_name,
                'activity_name': p.activity_name,
                'category': p.category,
                'status': p.status,
                'end_date': p.end_date.isoformat() if p.end_date else None,
                'developer': p.developer
            })

    all_developers = sorted(list(set(
        d.strip() for p in Project.query.all() if p.developer
        for d in p.developer.split(',') if d.strip()
    )))

    return jsonify({
        'total_projects': total,
        'in_progress': in_progress,
        'under_uat': under_uat,
        'awaiting': awaiting,
        'completed': completed,
        'not_started': not_started,
        'status_distribution': status_distribution,
        'category_counts': cat_counts,
        'developer_load': developer_load,
        'app_bot_distribution': app_bot,
        'all_developers': all_developers,
        'overdue': overdue
    })


# ==================== TRACKER ====================
@app.route('/tracker')
@login_required
def tracker():
    query = Project.query
    category = request.args.get('category', '')
    project_name = request.args.get('project_name', '')
    activity_name = request.args.get('activity_name', '')
    location = request.args.get('location', '')
    status = request.args.get('status', '')
    developer = request.args.get('developer', '')
    agent = request.args.get('agent_application', '')

    if category:
        query = query.filter(Project.category == category)
    if project_name:
        query = query.filter(Project.project_name.ilike(f'%{project_name}%'))
    if activity_name:
        query = query.filter(Project.activity_name.ilike(f'%{activity_name}%'))
    if location:
        query = query.filter(Project.location == location)
    if status:
        query = query.filter(Project.status == status)
    if developer:
        query = query.filter(Project.developer.ilike(f'%{developer}%'))
    if agent:
        query = query.filter(Project.agent_application == agent)

    projects = query.order_by(Project.project_name, Project.activity_name, Project.id.desc()).all()
    return render_template('index.html', projects=projects, is_authorized=is_authorized(),
                           current_category=category)


@app.route('/search_developers')
@login_required
def search_developers():
    q = request.args.get('q', '').strip()
    if len(q) < 2:
        return jsonify([])
    try:
        engine = create_engine(EXTERNAL_DB_URI)
        with engine.connect() as conn:
            sql = text("""
                SELECT TOP 30 t_psno, t_name
                FROM tltcom001185
                WHERE t_psno LIKE :q OR t_name LIKE :q
                ORDER BY t_name
            """)
            result = conn.execute(sql, {"q": f"%{q}%"})
            rows = [{"psno": r[0], "name": r[1]} for r in result]
        return jsonify(rows)
    except Exception as e:
        print("Developer search error:", e)
        return jsonify([])


@app.route('/add', methods=['POST'])
@login_required
def add():
    if not is_authorized():
        flash("You are not authorized to add projects", "error")
        return redirect(url_for('tracker'))

    data = request.form
    file_path = None
    if 'attachment' in request.files:
        file = request.files['attachment']
        if file and file.filename and allowed_file(file.filename):
            filename = secure_filename(file.filename)
            save_path = os.path.join(app.config['UPLOAD_FOLDER'], filename)
            file.save(save_path)
            file_path = f'/static/uploads/projects/{filename}'

    developers = request.form.getlist('developer')
    developer_str = ', '.join([d.strip() for d in developers if d.strip()])

    try:
        new_project = Project(
            category=data.get('category') or 'GEN AI',
            project_name=data.get('project_name'),
            activity_name=data.get('activity_name'),
            developer=developer_str,
            external_team=data.get('external_team'),
            agent_application=data.get('agent_application'),
            dept=data.get('dept'),
            status=data.get('status') or 'Not Started',
            location=data.get('location'),
            priority=data.get('priority'),
            user=data.get('user'),
            start_date=parse_date(data.get('start_date')),
            end_date=parse_date(data.get('end_date')),
            comments=data.get('comments'),
            url=data.get('url'),
            attachment_path=file_path
        )
        db.session.add(new_project)
        db.session.commit()
        flash("Activity / Project added successfully!", "success")
    except Exception as e:
        db.session.rollback()
        flash(f"Error: {str(e)}", "error")
    return redirect(url_for('tracker'))


@app.route('/update/<int:id>', methods=['POST'])
@login_required
def update(id):
    if not is_authorized():
        flash("You are not authorized to edit", "error")
        return redirect(url_for('tracker'))

    project = Project.query.get_or_404(id)
    data = request.form

    if 'attachment' in request.files:
        file = request.files['attachment']
        if file and file.filename and allowed_file(file.filename):
            filename = secure_filename(file.filename)
            save_path = os.path.join(app.config['UPLOAD_FOLDER'], filename)
            file.save(save_path)
            project.attachment_path = f'/static/uploads/projects/{filename}'

    developers = request.form.getlist('developer')
    developer_str = ', '.join([d.strip() for d in developers if d.strip()])

    try:
        project.category = data.get('category') or project.category
        project.project_name = data.get('project_name')
        project.activity_name = data.get('activity_name')
        project.developer = developer_str
        project.external_team = data.get('external_team')
        project.agent_application = data.get('agent_application')
        project.dept = data.get('dept')
        project.status = data.get('status')
        project.location = data.get('location')
        project.priority = data.get('priority')
        project.user = data.get('user')
        project.start_date = parse_date(data.get('start_date'))
        project.end_date = parse_date(data.get('end_date'))
        project.comments = data.get('comments')
        project.url = data.get('url')
        db.session.commit()
        flash("Updated successfully!", "success")
    except Exception as e:
        db.session.rollback()
        flash(f"Error: {str(e)}", "error")
    return redirect(url_for('tracker'))


@app.route('/get_project/<int:id>')
@login_required
def get_project(id):
    project = Project.query.get_or_404(id)
    return jsonify(project.to_dict())


@app.route('/import_excel', methods=['POST'])
@login_required
def import_excel():
    if not is_authorized():
        flash("Unauthorized", "error")
        return redirect(url_for('tracker'))

    if 'excel_file' not in request.files:
        flash("No file selected", "error")
        return redirect(url_for('tracker'))

    file = request.files['excel_file']
    if not file.filename or not (file.filename.endswith('.xlsx') or file.filename.endswith('.xls')):
        flash("Please upload .xlsx or .xls", "error")
        return redirect(url_for('tracker'))

    try:
        df = pd.read_excel(file)
        df.columns = [str(c).strip().lower().replace(' ', '_') for c in df.columns]
        if 'project_name' not in df.columns:
            flash("Missing required column: project_name", "error")
            return redirect(url_for('tracker'))

        count = 0
        for _, row in df.iterrows():
            cat = str(row.get('category', 'GEN AI')).strip().upper()
            if cat not in ('GEN AI', 'CV'):
                cat = 'GEN AI'
            sd = row.get('start_date')
            ed = row.get('end_date')
            start_d = None
            end_d = None
            if pd.notna(sd):
                try:
                    start_d = pd.to_datetime(sd).date()
                except Exception:
                    pass
            if pd.notna(ed):
                try:
                    end_d = pd.to_datetime(ed).date()
                except Exception:
                    pass

            project = Project(
                category=cat,
                project_name=str(row.get('project_name', '')).strip(),
                activity_name=str(row.get('activity_name', '')).strip() if pd.notna(row.get('activity_name')) else None,
                developer=str(row.get('developer', '')).strip() if pd.notna(row.get('developer')) else None,
                external_team=str(row.get('external_team', '')).strip() if pd.notna(row.get('external_team')) else None,
                agent_application=str(row.get('agent_application', '')).strip() if pd.notna(row.get('agent_application')) else None,
                dept=str(row.get('dept', '') or row.get('department', '')).strip() if pd.notna(row.get('dept') or row.get('department')) else None,
                status=str(row.get('status', 'Not Started')).strip() if pd.notna(row.get('status')) else 'Not Started',
                location=str(row.get('location', '')).strip() if pd.notna(row.get('location')) else None,
                priority=str(row.get('priority', '')).strip() if pd.notna(row.get('priority')) else None,
                user=str(row.get('user', '')).strip() if pd.notna(row.get('user')) else None,
                start_date=start_d,
                end_date=end_d,
                comments=str(row.get('comments', '')).strip() if pd.notna(row.get('comments')) else None,
                url=str(row.get('url', '')).strip() if pd.notna(row.get('url')) else None,
            )
            if project.project_name:
                db.session.add(project)
                count += 1
        db.session.commit()
        flash(f"Successfully imported {count} rows!", "success")
    except Exception as e:
        db.session.rollback()
        flash(f"Import failed: {str(e)}", "error")
    return redirect(url_for('tracker'))


@app.route('/export')
@login_required
def export():
    projects = Project.query.all()
    data = [p.to_dict() for p in projects]
    df = pd.DataFrame(data)
    excel_path = os.path.join(BASE_DIR, 'aico_projects.xlsx')
    with pd.ExcelWriter(excel_path, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Projects')
        ws = writer.sheets['Projects']
        header_fill = PatternFill(start_color='4F46E5', end_color='7C3AED', fill_type='solid')
        header_font = Font(color='FFFFFF', bold=True)
        for cell in ws[1]:
            cell.fill = header_fill
            cell.font = header_font
    return send_file(excel_path, as_attachment=True)


# ==================== HIGHLIGHTS ====================
@app.route('/highlights')
@login_required
def highlights():
    highlights = Highlight.query.order_by(Highlight.created_at.desc()).all()
    return render_template('highlights.html', highlights=highlights, is_authorized=is_authorized())


@app.route('/add_highlight', methods=['POST'])
@login_required
def add_highlight():
    if not is_authorized():
        flash("Unauthorized", "error")
        return redirect(url_for('highlights'))
    text = request.form.get('text', '').strip()
    if text:
        db.session.add(Highlight(text=text))
        db.session.commit()
        flash("Highlight added!", "success")
    return redirect(url_for('highlights'))


@app.route('/delete_highlight/<int:id>')
@login_required
def delete_highlight(id):
    if not is_authorized():
        flash("Unauthorized", "error")
        return redirect(url_for('highlights'))
    h = Highlight.query.get_or_404(id)
    db.session.delete(h)
    db.session.commit()
    flash("Highlight deleted", "success")
    return redirect(url_for('highlights'))


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8083, debug=False,threaded=True)