"""Portable owner data; restores only add records and never replace existing work."""

from datetime import UTC, datetime
from itertools import batched

from fastapi import APIRouter, Depends, HTTPException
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


def existing_records(db: DB, model, key, records, apply):
    """Read only records not added by this restore, including concurrent inserts."""
    if not records:
        return {}
    column = getattr(model, key)
    remaining = set(records)
    if apply:
        inserted = db.scalars(
            insert(model)
            .values(list(records.values()))
            .on_conflict_do_nothing(index_elements=[column])
            .returning(column)
        )
        remaining.difference_update(inserted)
    if not remaining:
        return {}
    rows = db.execute(select(model.__table__).where(column.in_(remaining))).mappings()
    existing = {row[key]: row for row in rows}
    if apply and len(existing) != len(remaining):
        # Another session deleted a conflicting row after INSERT skipped it.
        raise HTTPException(
            409, "Data changed during restore. Preview the backup again."
        )
    return existing


def restore_entries(db: DB, report: RestoreReport, name, model, entries, problems):
    counts = getattr(report, name)
    key = "problem_id" if model is Progress else "id"
    # Bound parameters and memory, particularly for full solution bodies.
    for batch in batched(entries, 100):
        mapped = []
        for item in batch:
            slug, target = problems[item.problem_id]
            values = item.model_dump()
            values["problem_id"] = target
            mapped.append((slug, values))

        records = {v[key]: v for _, v in mapped if v["problem_id"] is not None}
        existing = existing_records(db, model, key, records, report.applied)
        # Retain backup order for the bounded issue list.
        for slug, values in mapped:
            if values["problem_id"] is None:
                counts.unavailable += 1
                reason = "Problem is absent from this catalogue"
            elif values[key] not in existing:
                counts.added += 1
                continue
            elif existing[values[key]] == values:
                counts.unchanged += 1
                continue
            else:
                counts.conflicts += 1
                reason = "Existing record differs and will be kept"
            if len(report.issues) < 100:
                report.issues.append(
                    RestoreIssue(kind=name, problem=slug, reason=reason)
                )


def restore(body: BackupDocument, db: DB, apply: bool) -> RestoreReport:
    catalogue = dict(db.execute(select(Problem.lc_slug, Problem.id)).tuples().all())
    problems = {p.id: (p.lc_slug, catalogue.get(p.lc_slug)) for p in body.problems}
    report = RestoreReport(
        progress=RestoreCounts(),
        practices=RestoreCounts(),
        solutions=RestoreCounts(),
        status_changes=RestoreCounts(),
        applied=apply,
    )
    for name, model in [
        ("progress", Progress),
        ("practices", Practice),
        ("solutions", Solution),
        ("status_changes", StatusChange),
    ]:
        restore_entries(db, report, name, model, getattr(body, name), problems)
    if apply:
        db.commit()
    return report


@router.post("/restore/preview")
def preview_restore(body: BackupDocument, db: DB) -> RestoreReport:
    return restore(body, db, False)


@router.post("/restore")
def apply_restore(body: BackupDocument, db: DB) -> RestoreReport:
    return restore(body, db, True)
