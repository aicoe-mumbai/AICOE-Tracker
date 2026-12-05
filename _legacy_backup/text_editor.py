# Run from the same folder where aico_tracker.db and app.py are present

from app import app, db, AuthorizedUser

PS_NO = "20400724"

with app.app_context():
    existing = AuthorizedUser.query.filter_by(ps_no=PS_NO).first()
    if existing:
        print(f"PS No {PS_NO} is already an authorized editor.")
    else:
        db.session.add(AuthorizedUser(ps_no=PS_NO))
        db.session.commit()
        print(f"PS No {PS_NO} added successfully as AICoE editor.")
