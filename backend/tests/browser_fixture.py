"""Seed only an explicitly selected disposable local browser-test database."""

import os

from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from patterna.db import engine
from patterna.models import Progress
from patterna.seed import seed_catalogue

if os.environ.get("PATTERNA_BROWSER_FIXTURE") != "1":
    raise SystemExit("Set PATTERNA_BROWSER_FIXTURE=1 for a disposable test database")
if make_url(os.environ["PATTERNA_DATABASE_URL"]).host not in {"127.0.0.1", "localhost"}:
    raise SystemExit("Browser fixtures require a local disposable database")
seed_catalogue()
with Session(engine()) as db:
    if db.get(Progress, 1) is None:
        db.add(Progress(problem_id=1, needs_review=True))
        db.commit()
