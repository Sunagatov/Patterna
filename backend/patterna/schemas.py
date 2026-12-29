import re
from datetime import UTC, date, datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    field_validator,
    model_validator,
)
from pydantic.alias_generators import to_camel

MAX_SOLUTION_VERSION = 2_147_483_647

Status = Literal["Not started", "In progress", "Unsolved", "Solved"]
Difficulty = Literal["Easy", "Medium", "Hard", "Very Hard"]
StudyListId = Literal[
    "nc250",
    "nc150",
    "blind75",
    "ncall",
    "leetcode75",
    "top100liked",
    "topinterview150",
    "premiumalgo100",
    "leetcodefree",
]


class ApiModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
        extra="forbid",
    )

    @field_validator("*")
    @classmethod
    def validate_storage_values(cls, value):
        if isinstance(value, str) and "\x00" in value:
            raise ValueError("Text cannot contain null bytes")
        if isinstance(value, datetime):
            # PostgreSQL can store UTC years that Python cannot read back.
            try:
                value.astimezone(UTC)
            except OverflowError:
                raise ValueError("Timestamp falls outside the UTC range") from None
        return value


class ApiError(ApiModel):
    detail: str


class Login(ApiModel):
    password: str = Field(min_length=1, max_length=256)


class ProgressPatch(ApiModel):
    status: Status | None = None
    needs_review: StrictBool | None = None

    @model_validator(mode="after")
    def require_change(self):
        if self.status is None and self.needs_review is None:
            raise ValueError("Supply a status or review flag")
        return self


class ProgressView(ApiModel):
    status: Status
    needs_review: StrictBool
    first_solved_at: AwareDatetime | None = None
    status_changed_at: AwareDatetime | None = None


class StatusChangeView(ApiModel):
    id: UUID
    problem_id: StrictInt
    from_status: Status
    to_status: Status
    changed_at: AwareDatetime

    @model_validator(mode="after")
    def require_transition(self):
        if self.from_status == self.to_status:
            raise ValueError("A status change needs different statuses")
        return self


class PracticeEntry(ApiModel):
    id: UUID
    date: date

    @field_validator("date", mode="before")
    @classmethod
    def require_calendar_date(cls, value):
        if not isinstance(value, date) and (
            not isinstance(value, str)
            or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value)
        ):
            raise ValueError("Use a calendar date in YYYY-MM-DD format")
        return value


class PracticeWrite(PracticeEntry):
    @field_validator("date")
    @classmethod
    def check_date(cls, value):
        if value > datetime.now(ZoneInfo("Europe/London")).date():
            raise ValueError("Practice date cannot be in the future")
        return value


class ProblemView(ProgressView):
    id: int
    title: str
    difficulty: Difficulty
    category: str
    list_categories: dict[StudyListId, str]
    lc_slug: str
    nc_slug: str
    lists: list[StudyListId]
    tags: list[str]
    history: list[PracticeEntry]


class ProblemExample(ApiModel):
    input: str
    output: str
    explanation: str | None = None
    label: str | None = None


class ProblemQuestion(ApiModel):
    description: list[str] = Field(min_length=1)
    examples: list[ProblemExample]
    constraints: list[str]
    requirements: list[str] = Field(default_factory=list)
    follow_ups: list[str] = Field(default_factory=list)
    hints: list[str] = Field(default_factory=list)


class SolutionDraft(ApiModel):
    title: str = Field(max_length=120)
    language: str = Field(max_length=40)
    approach: str = Field(max_length=200)
    time_complexity: str = Field(max_length=80)
    space_complexity: str = Field(max_length=80)
    code: str = Field(max_length=200_000)
    thoughts: str = Field(max_length=200_000)


class SolutionWrite(SolutionDraft):
    version: StrictInt = Field(ge=0, le=MAX_SOLUTION_VERSION)

    @model_validator(mode="after")
    def require_content(self):
        if self.code.strip():
            return self
        in_fence = False
        for line in re.split(r"\r\n?|\n", self.thoughts):
            if line.startswith("```"):
                in_fence = not in_fence
                continue
            content = (
                line.strip() if in_fence else re.sub(r"^[0-9]+\. |[#*`_\s-]", "", line)
            )
            if content:
                return self
        raise ValueError("Add code or thoughts before saving this solution")


class SolutionRecord(SolutionDraft):
    id: UUID
    problem_id: StrictInt
    created_at: AwareDatetime
    updated_at: AwareDatetime


class ImportedSolution(SolutionRecord):
    @model_validator(mode="after")
    def require_legacy_content(self):
        # Browser imports may contain placeholders saved by earlier releases.
        if not (self.code.strip() or re.sub(r"[#*`_\s-]", "", self.thoughts)):
            raise ValueError("Add code or thoughts before saving this solution")
        return self


class SolutionView(SolutionRecord):
    version: StrictInt = Field(ge=1, le=MAX_SOLUTION_VERSION)


class ImportedProgress(ProgressPatch):
    problem_id: StrictInt


class ImportedPractice(PracticeWrite):
    problem_id: StrictInt


class ImportPayload(ApiModel):
    id: UUID
    progress: list[ImportedProgress] = Field(max_length=250)
    practices: list[ImportedPractice] = Field(max_length=10000)
    solutions: list[ImportedSolution] = Field(max_length=1000)


class Workspace(ApiModel):
    problems: list[ProblemView]
    solutions: list[SolutionView]


class BackupProblem(ApiModel):
    id: StrictInt
    lc_slug: str = Field(
        min_length=1, max_length=160, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$"
    )


class BackupProgress(ProgressView):
    problem_id: StrictInt


class BackupPractice(PracticeEntry):
    problem_id: StrictInt


class RestoreIssue(ApiModel):
    kind: str
    problem: str
    reason: str


class BackupDocument(ApiModel):
    format: Literal["patterna-backup"]
    version: Literal[1]
    exported_at: AwareDatetime
    problems: list[BackupProblem] = Field(max_length=20000)
    progress: list[BackupProgress] = Field(max_length=20000)
    practices: list[BackupPractice] = Field(max_length=100000)
    solutions: list[SolutionView] = Field(max_length=10000)
    status_changes: list[StatusChangeView] = Field(
        default_factory=list, max_length=100000
    )

    @field_validator("version", mode="before")
    @classmethod
    def require_integer_version(cls, value):
        # Literal[1] alone also accepts true through Python equality.
        if type(value) is not int:
            raise ValueError("Backup version must be an integer")
        return value

    @model_validator(mode="after")
    def validate_identities(self):
        ids = {problem.id for problem in self.problems}
        if len(ids) != len(self.problems) or len(
            {p.lc_slug for p in self.problems}
        ) != len(ids):
            raise ValueError("Problem identities must be unique")
        for entries, key in [
            (self.progress, "problem_id"),
            (self.practices, "id"),
            (self.solutions, "id"),
            (self.status_changes, "id"),
        ]:
            if len({getattr(item, key) for item in entries}) != len(entries):
                raise ValueError("Duplicate backup record identity")
            if any(item.problem_id not in ids for item in entries):
                raise ValueError("Backup record references an unknown problem")
        return self


class RestoreCounts(ApiModel):
    added: int = 0
    unchanged: int = 0
    conflicts: int = 0
    unavailable: int = 0


class RestoreReport(ApiModel):
    progress: RestoreCounts
    practices: RestoreCounts
    solutions: RestoreCounts
    status_changes: RestoreCounts
    applied: bool = False
    issues: list[RestoreIssue] = Field(default_factory=list)
