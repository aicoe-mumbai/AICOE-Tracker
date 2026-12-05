




from app import app, db, AuthorizedUser

ps_nos = [
    "20319693",
    "20340562",
    "20372227",
    "20399411",
    "20396557",
    "20353998",
    "20385509",
    "20396453",
    "20396559",
    "20396558",
    "20399425",
    "20322067",
    "20391970",
    "20396555",
    "20372356",
    "20396554",
    "20399400",
    "20398051"
]

with app.app_context():
    for ps in ps_nos:
        exists = AuthorizedUser.query.filter_by(ps_no=ps).first()

        if not exists:
            db.session.add(
                AuthorizedUser(ps_no=ps)
            )
            print(f"Added: {ps}")
        else:
            print(f"Already Exists: {ps}")

    db.session.commit()

print("Done")