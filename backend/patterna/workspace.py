from datetime import UTC, datetime
from itertools import batched
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import delete, func, or_, select, text, update
from sqlalchemy.dialects.postgresql import aggregate_order_by, insert

from .auth import DB, require_owner
from .models import (
    BrowserImport,
    Practice,
    Problem,
    ProblemDetail,
    Progress,
    Solution,
    StatusChange,
)
from .schemas import (
    MAX_SOLUTION_VERSION,
    ImportPayload,
    PracticeEntry,
    PracticeWrite,
    ProblemQuestion,
    ProblemView,
    ProgressPatch,
    ProgressView,
    SolutionView,
    SolutionWrite,
    StatusChangeView,
    Workspace,
)

router = APIRouter(
    prefix="/api", dependencies=[Depends(require_owner)], tags=["workspace"]
)


def _workspace_problems():
    # Aggregate practices first so each problem appears once, even with a long history.
    entry = func.json_build_object("id", Practice.id, "date", Practice.date)
    history = (
        select(
            Practice.problem_id,
            func.json_agg(aggregate_order_by(entry, Practice.date, Practice.id)).label(
                "history"
            ),
        )
        .group_by(Practice.problem_id)
        .subquery()
    )
    rows = (
        select(
            Problem.id,
            Problem.title,
            Problem.difficulty,
            Problem.category,
            Problem.list_categories,
            Problem.lc_slug,
            Problem.nc_slug,
            Problem.lists,
            Problem.tags,
            func.coalesce(Progress.status, "Not started").label("status"),
            func.coalesce(Progress.needs_review, False).label("needs_review"),
            Progress.first_solved_at,
            Progress.status_changed_at,
            func.coalesce(history.c.history, text("'[]'::json")).label("history"),
        )
        .outerjoin(Progress, Progress.problem_id == Problem.id)
        .outerjoin(history, history.c.problem_id == Problem.id)
        .subquery()
    )
    # Derive both orders from the projection so PostgreSQL can send compact
    # rows without repeating every field name thousands of times.
    values = func.json_build_array(*rows.c)
    catalog = func.json_agg(aggregate_order_by(values, rows.c.id))
    return select(catalog), rows.c.keys()


_PROBLEMS, _PROBLEM_FIELDS = _workspace_problems()


def snapshot(db: DB, include_solutions: bool = True) -> Workspace:
    problems = [
        ProblemView.model_validate(dict(zip(_PROBLEM_FIELDS, row, strict=True)))
        for row in db.scalar(_PROBLEMS) or []
    ]
    solutions = (
        [
            SolutionView.model_validate(solution)
            for solution in db.scalars(
                select(Solution).order_by(Solution.created_at, Solution.id)
            )
        ]
        if include_solutions
        else []
    )
    return Workspace(problems=problems, solutions=solutions)


@router.get("/workspace")
def get_workspace(db: DB, include_solutions: bool = True) -> Workspace:
    # Older clients retain their response contract during a rolling release.
    return snapshot(db, include_solutions)


@router.get("/problems/{problem_id}/solutions")
def get_solutions(problem_id: int, db: DB) -> list[SolutionView]:
    require_problem(db, problem_id)
    return [
        SolutionView.model_validate(row)
        for row in db.scalars(
            select(Solution)
            .where(Solution.problem_id == problem_id)
            .order_by(Solution.created_at, Solution.id)
        )
    ]


@router.get("/problems/{problem_id}/status-history")
def get_status_history(problem_id: int, db: DB) -> list[StatusChangeView]:
    require_problem(db, problem_id)
    return [
        StatusChangeView.model_validate(row)
        for row in db.scalars(
            select(StatusChange)
            .where(StatusChange.problem_id == problem_id)
            .order_by(StatusChange.changed_at, StatusChange.id)
        )
    ]


def require_problem(db: DB, problem_id: int):
    if db.get(Problem, problem_id) is None:
        raise HTTPException(404, "Problem not found")


@router.get("/problems/{problem_id}/question")
def get_question(problem_id: int, db: DB) -> ProblemQuestion | None:
    require_problem(db, problem_id)
    for platform in ("neetcode", "leetcode"):
        details = db.get(ProblemDetail, (problem_id, platform))
        if details and details.question is not None:
            return ProblemQuestion.model_validate(details.question)
    return None


@router.patch("/problems/{problem_id}/progress")
def change_progress(problem_id: int, body: ProgressPatch, db: DB) -> ProgressView:
    require_problem(db, problem_id)
    db.execute(insert(Progress).values(problem_id=problem_id).on_conflict_do_nothing())
    row = db.scalars(
        select(Progress).where(Progress.problem_id == problem_id).with_for_update()
    ).one()
    if body.status is not None and body.status != row.status:
        now = datetime.now(UTC)
        db.add(
            StatusChange(
                id=uuid4(),
                problem_id=problem_id,
                from_status=row.status,
                to_status=body.status,
                changed_at=now,
            )
        )
        row.status = body.status
        row.status_changed_at = now
        if body.status == "Solved" and row.first_solved_at is None:
            row.first_solved_at = now
    if body.needs_review is not None:
        row.needs_review = body.needs_review
    result = ProgressView.model_validate(row)
    db.commit()
    return result


@router.put("/problems/{problem_id}/practices/{practice_id}")
def log_practice(
    problem_id: int, practice_id: UUID, body: PracticeWrite, db: DB
) -> PracticeEntry:
    require_problem(db, problem_id)
    if practice_id != body.id:
        raise HTTPException(422, "Practice ID must match its URL")
    db.execute(
        insert(Practice)
        .values(problem_id=problem_id, **body.model_dump())
        .on_conflict_do_nothing()
    )
    entry = db.get(Practice, practice_id)
    if entry is None or entry.problem_id != problem_id or entry.date != body.date:
        raise HTTPException(409, "That practice ID already belongs to another entry")
    db.commit()
    return body


@router.delete("/problems/{problem_id}/practices/{practice_id}", status_code=204)
def delete_practice(problem_id: int, practice_id: UUID, db: DB):
    require_problem(db, problem_id)
    db.execute(
        delete(Practice).where(
            Practice.problem_id == problem_id, Practice.id == practice_id
        )
    )
    db.commit()


@router.put("/problems/{problem_id}/solutions/{solution_id}")
def save_solution(
    problem_id: int, solution_id: UUID, body: SolutionWrite, db: DB
) -> SolutionView:
    require_problem(db, problem_id)
    now = datetime.now(UTC)
    content = body.model_dump(exclude={"version"})
    if body.version == 0:
        statement = (
            insert(Solution)
            .values(
                id=solution_id,
                problem_id=problem_id,
                created_at=now,
                updated_at=now,
                **content,
            )
            .on_conflict_do_nothing()
        )
    else:
        changed = or_(
            *(
                getattr(Solution, key).is_distinct_from(value)
                for key, value in content.items()
            )
        )
        statement = (
            update(Solution)
            .where(
                Solution.id == solution_id,
                Solution.problem_id == problem_id,
                Solution.version == body.version,
                Solution.version < MAX_SOLUTION_VERSION,
                changed,
            )
            .values(updated_at=now, version=Solution.version + 1, **content)
        )
    row = db.scalars(statement.returning(Solution)).one_or_none()
    if row is None:
        existing = db.get(Solution, solution_id)
        if (
            existing is not None
            and existing.problem_id == problem_id
            and existing.version in (body.version, body.version + 1)
            and all(getattr(existing, key) == value for key, value in content.items())
        ):
            row = existing
        elif (
            existing is not None
            and existing.problem_id == problem_id
            and existing.version == body.version == MAX_SOLUTION_VERSION
        ):
            raise HTTPException(
                409,
                "This solution reached its version limit. Copy your draft into a new solution.",
            )
    if row is None:
        raise HTTPException(
            409,
            "This solution changed elsewhere. Copy your draft and reload before saving.",
        )
    result = SolutionView.model_validate(row)
    db.commit()
    return result


@router.delete("/problems/{problem_id}/solutions/{solution_id}", status_code=204)
def delete_solution(
    problem_id: int, solution_id: UUID, version: Annotated[int, Query(ge=1)], db: DB
):
    require_problem(db, problem_id)
    result = db.execute(
        delete(Solution).where(
            Solution.problem_id == problem_id,
            Solution.id == solution_id,
            Solution.version == version,
        )
    )
    if result.rowcount != 1 and db.get(Solution, solution_id) is not None:
        raise HTTPException(
            409, "This solution changed elsewhere. Reload before deleting."
        )
    db.commit()


def import_records(db: DB, model, entries, key, label):
    unique = {}
    for entry in entries:
        identity = getattr(entry, key)
        if identity in unique and unique[identity] != entry:
            raise HTTPException(
                422,
                f"The import contains conflicting {label} records for the same ID",
            )
        unique[identity] = entry
    # Multi-row INSERT requires matching keys. Missing progress fields use
    # their database defaults, independently for status and review.
    groups = {}
    for entry in unique.values():
        values = entry.model_dump(exclude_none=True)
        groups.setdefault(tuple(values), []).append(values)
    for records in groups.values():
        for batch in batched(records, 100):
            db.execute(insert(model).values(list(batch)).on_conflict_do_nothing())


@router.post("/browser-import")
def import_browser_data(
    body: ImportPayload, db: DB, include_solutions: bool = True
) -> Workspace:
    claimed = db.scalar(
        insert(BrowserImport)
        .values(id=body.id)
        .on_conflict_do_nothing()
        .returning(BrowserImport.id)
    )
    if claimed is None:
        return snapshot(db, include_solutions)

    problem_ids = set(db.scalars(select(Problem.id)))
    if any(
        item.problem_id not in problem_ids
        for item in (*body.progress, *body.practices, *body.solutions)
    ):
        raise HTTPException(
            422, "The import references a problem outside the current catalogue"
        )
    for model, entries, key, label in [
        (Progress, body.progress, "problem_id", "progress"),
        (Practice, body.practices, "id", "practice"),
        (Solution, body.solutions, "id", "solution"),
    ]:
        import_records(db, model, entries, key, label)
    db.commit()
    return snapshot(db, include_solutions)
