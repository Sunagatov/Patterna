"""Portable owner data; restores only add records and never replace existing work."""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from .auth import DB, require_owner
from .models import Practice, Problem, Progress, Solution, StatusChange
from .schemas import (
    BackupDocument,
    BackupPractice,
    BackupProblem,
    BackupProgress,
    RestoreCounts,
    RestoreIssue,
    RestoreReport,
    SolutionView,
    StatusChangeView,
)

router = APIRouter(
    prefix="/api/data", dependencies=[Depends(require_owner)], tags=["data"]
)


@router.get("/export")
def export_data(db: DB) -> BackupDocument:
    # One consistent database snapshot; authentication data is never included.
    # GET exports are called in their own fresh transaction.
    db.rollback()  # End the read-only authentication transaction first.
    db.connection(execution_options={"isolation_level": "REPEATABLE READ"})
    return BackupDocument(
        format="patterna-backup",
        version=1,
        exported_at=datetime.now(UTC),
        problems=[
            BackupProblem.model_validate(p)
            for p in db.scalars(select(Problem).order_by(Problem.id))
        ],
        progress=[
            BackupProgress.model_validate(p)
            for p in db.scalars(select(Progress).order_by(Progress.problem_id))
        ],
        practices=[
            BackupPractice.model_validate(p)
            for p in db.scalars(select(Practice).order_by(Practice.id))
        ],
        solutions=[
            SolutionView.model_validate(p)
            for p in db.scalars(select(Solution).order_by(Solution.id))
        ],
        status_changes=[
            StatusChangeView.model_validate(p)
            for p in db.scalars(select(StatusChange).order_by(StatusChange.id))
        ],
    )


def restore(body: BackupDocument, db: DB, apply: bool) -> RestoreReport:
    catalogue = {p.lc_slug: p.id for p in db.scalars(select(Problem))}
    identities = {p.id: p.lc_slug for p in body.problems}
    report = RestoreReport(
        progress=RestoreCounts(),
        practices=RestoreCounts(),
        solutions=RestoreCounts(),
        status_changes=RestoreCounts(),
        applied=apply,
    )
    for name, model, entries, key in [
        ("progress", Progress, body.progress, "problem_id"),
        ("practices", Practice, body.practices, "id"),
        ("solutions", Solution, body.solutions, "id"),
        ("status_changes", StatusChange, body.status_changes, "id"),
    ]:
        counts = getattr(report, name)
        for item in entries:
            slug = identities[item.problem_id]
            target = catalogue.get(slug)
            if target is None:
                counts.unavailable += 1
                if len(report.issues) < 100:
                    report.issues.append(
                        RestoreIssue(
                            kind=name,
                            problem=slug,
                            reason="Problem is absent from this catalogue",
                        )
                    )
                continue
            values = item.model_dump()
            values["problem_id"] = target
            identity = values[key]
            existing = db.get(model, identity)
            if existing is None and apply:
                inserted = db.scalar(
                    insert(model)
                    .values(**values)
                    .on_conflict_do_nothing()
                    .returning(getattr(model, key))
                )
                if inserted is None:
                    existing = db.get(model, identity)
            if existing is None:
                counts.added += 1
            elif all(
                getattr(existing, field) == value for field, value in values.items()
            ):
                counts.unchanged += 1
            else:
                counts.conflicts += 1
                if len(report.issues) < 100:
                    report.issues.append(
                        RestoreIssue(
                            kind=name,
                            problem=slug,
                            reason="Existing record differs and will be kept",
                        )
                    )
    if apply:
        db.commit()
    return report


@router.post("/restore/preview")
def preview_restore(body: BackupDocument, db: DB) -> RestoreReport:
    return restore(body, db, False)


@router.post("/restore")
def apply_restore(body: BackupDocument, db: DB) -> RestoreReport:
    return restore(body, db, True)
