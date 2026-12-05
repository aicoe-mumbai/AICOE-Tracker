# AICoE ProjectNest - Complete Package

## Features
- Category: GEN AI / CV (primary filter on Dashboard + Tracker)
- Activities under Projects (multiple rows per project name)
- Start Date & End Date
- External Team Members
- Status lifecycle: Not Started, Work in Progress, Under Development, Under UAT, Awaiting, On Hold, Completed
- Overdue highlighting (red) when End Date passed and status is not Completed / On Hold
- Multi-developer search from external MSSQL
- Excel Import / Export
- Key Highlights for senior reviews
- Fully local static assets (on-prem ready)

## Folder Structure
```
aico_tracker/
├── app.py
├── requirements.txt
├── README.md
├── templates/
│   ├── login.html
│   ├── splash.html
│   ├── dashboard.html
│   ├── index.html
│   └── highlights.html
└── static/
    ├── css/  (materialize.min.css, material-icons.css)
    ├── js/   (materialize.min.js, chart.umd.min.js)
    ├── fonts/ (MaterialIcons-Regular.ttf)
    ├── images/logo.png   <-- REPLACE with your real logo
    └── uploads/projects/
```

## Setup (On-Prem)
1. Install Python 3.9+
2. `pip install -r requirements.txt`
3. For developer search: install ODBC Driver 17 for SQL Server
4. Replace `static/images/logo.png` with your logo
5. First run creates `aico_tracker.db` automatically
6. Run: `python app.py`
7. Open: http://127.0.0.1:5001

## Default Authorized User
PS No: 20340595 (can edit/add/import)

## Excel Import Columns
Required: project_name
Optional: category, activity_name, developer, external_team, agent_application, dept, status, location, priority, user, start_date, end_date, comments, url

## Notes
- If you had an old DB, delete `aico_tracker.db` once so new columns are created.
- External developer search needs network access to erpread.ltdic.com
