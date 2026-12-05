# AICoE ProjectNest v2

A project portfolio tracker with an executive dashboard. It replaces the old one-row-per-activity tracker with a **Project → Tasks** model.

It runs fully on-prem: Chart.js, the icon font and all CSS/JS are bundled locally, so there is no CDN and no internet access.

The only network calls go to your **internal** services, exactly as in the old app:

- the LDAP DirectoryService, for login
- optionally, the ERP employee directory (MSSQL), for name lookup

## 1. Quick start (Linux)

```bash
cd AICOE_Tracker
pip install -r requirements.txt   # same versions as your current server, already installed there
python3 app.py                   # or ./start.sh
```

Open `http://<server-ip>:8084`.

## 2. Changing the port (8084 → 8083)

Pick any one of these:

| Where | What to change |
|---|---|
| `app.py`, **line 31** | `PORT = int(os.environ.get('AICOE_PORT', 8084))` → change `8084` to `8083` |
| `start.sh` | `AICOE_PORT=${AICOE_PORT:-8084}` → change `8084` to `8083` |
| Command line | `AICOE_PORT=8083 python3 app.py` |

Stop the old app on 8083 first, or the port will already be in use.

## 3. Moving your LIVE data (important)

This zip contains the database copy you sent. If your running server has newer entries:

1. Stop the old app.
2. Copy the live `aico_tracker.db` from the old folder into this folder, replacing the one here.
3. Start the new app.

On first start the migration runs **automatically, once**:

- A full backup is written first: `backups/aico_tracker_before_v2_<timestamp>.db`.
- Each old activity row becomes a **task**. Rows are grouped into **projects** by name, ignoring case, spaces, punctuation and common misspellings. For example, `GEOSPATIAL` / `GeoSpacial` / `Geo-Spatial` / `Geosspatial` become one project, and `TaTNaV` / `TatNav` become one project.
- Project start date = earliest task start. Project end date = latest task end. Project status is derived from its tasks.
- Category, location and Agent/App type use the most common value. Business user and external team are combined.
- Existing attachments, highlights and all authorized PS numbers are kept. The 20 existing editors become **Admins**.
- The old `projects` table is left untouched as a safety net.

Against your current data, this gives 152 activity rows → **101 projects / 152 tasks**. Anything merged wrongly can be fixed in the UI: edit the task and move it to another project, or delete it.

**Rollback:** stop the app and copy the backup DB back as `aico_tracker.db`. Then run the old app from `_legacy_backup/`.

## 4. Roles

| Role | Who | Can do |
|---|---|---|
| **Super Admin** | `20340595` (set in `app.py` → `SUPER_ADMINS`) | Everything, plus the **User Access** tab and permanent delete in the Recycle Bin |
| **Admin** | PS numbers added as Admin | Add, edit and delete projects and tasks; import; restore from the Recycle Bin; upload project plans |
| **Viewer** | PS numbers added as Viewer | Read-only |
| Any other employee | Not in the list | Read-only, same as the old app. The super admin can switch on *"Restrict login to listed users only"* to block them. |

## 5. Features

**Project Tracker**
- Each project row has a **+** button to add tasks.
- A project holds coordinator, tester, user, department, location, category, dates, status, URL, Git URL and multiple attachments.
- A task holds name, status, priority, developer(s), tester, dates, comments and Plane ID.
- Status can be changed inline.
- The **eye** button on a project opens a full-window view: all project details, attachments and every task one by one. The eye on a task shows that task's full details. Both can be printed.
- Filters: category, **project**, project status, health, task status, developer, coordinator, priority, location, Agent/App type, overdue only, and free-text search (which also matches Plane IDs).

**Executive Dashboard**
- An auto-written executive summary and 8 KPIs.
- Charts for health, status pipeline, task status, delivery trend, GEN AI vs CV, team workload, location and type.
- An attention panel listing overdue, due-soon and blocked items.
- A portfolio timeline (Gantt) and a sortable project scorecard.
- **Click any chart, KPI or legend to filter the whole page.** "Open in Tracker" carries the filters across.
- Print / Save as PDF.

**Recycle Bin** (admins only)
- Deleted projects and tasks are kept here and can be restored.
- The super admin can delete permanently.

**Key Highlights**
- Works as before.
- Below it, **Project Plans** shows one circle per member who has uploaded. Files can be Word, Excel, PDF, PowerPoint, images, video or text, and **open inside the app**. Each member deletes their own files.

**Excel**
- Export produces two sheets: Projects and Tasks.
- Import accepts the new template or the old single-sheet format.

## 6. Configuration (top of `app.py` or environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `AICOE_PORT` | 8084 | Port |
| `AICOE_SUPER_ADMINS` | 20340595 | Comma-separated super admins |
| `AICOE_EMPLOYEE_DIRECTORY` | 1 | Set to `0` to disable the MSSQL name lookup |
| `AICOE_MAX_UPLOAD_MB` | 200 | Upload size limit |
| `AICOE_AUTH_MODE` | ldap | `dev` = any password works. **Testing only, never in production.** |

## 7. Health rules used on the dashboard

| Health | Rule |
|---|---|
| **Completed** / **On Hold** | Taken directly from the project status |
| **Delayed** | Project end date has passed, or at least one task is overdue. A task is overdue when its end date has passed and it is not Completed or On Hold, the same rule as the old app. |
| **At Risk** | Any task is Awaiting, or the project is due within 14 days and is less than 75% complete |
| **Not Started** | Project status is Not Started and no task has been completed |
| **On Track** | Everything else |

## 8. File layout

```
app.py               routes, models, config (port on line 31)
legacy_migration.py  one-time old→new data merge
excel_io.py          export / import / template
previews.py          offline Word/Excel/PowerPoint/CSV preview
templates/           pages
static/              css, js (Chart.js local), icon font, logo
data/uploads/        project attachments + project plans (back this up with the DB)
_legacy_backup/      your previous app, untouched
```

Back up `aico_tracker.db` **and** the `data/` folder.

## 9. Notes

- Material Icons: the bundled `.woff2` was an old build missing many icons, so the app uses the `.ttf` file, as the original app did.
- `.doc`, `.xls` and `.ppt` (97-2003 formats) cannot be previewed offline. They show a download button. Use `.docx`, `.xlsx` or `.pptx` for in-app preview.
- PDFs open in the browser's built-in viewer (Chrome / Edge).
