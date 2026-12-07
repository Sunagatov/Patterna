from datetime import date, datetime
from uuid import UUID

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    String,
    Text,
    Uuid,
    false,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Problem(Base):
    __tablename__ = "problems"
    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    title: Mapped[str] = mapped_column(String(200))
    difficulty: Mapped[str] = mapped_column(String(12))
    category: Mapped[str] = mapped_column(String(80))
    list_categories: Mapped[dict[str, str]] = mapped_column(
        JSON, server_default=text("'{}'")
    )
    lc_slug: Mapped[str] = mapped_column(String(160), unique=True)
    nc_slug: Mapped[str] = mapped_column(String(160))
    lists: Mapped[list[str]] = mapped_column(JSON)
    tags: Mapped[list[str]] = mapped_column(JSON)


class ProblemDetail(Base):
    __tablename__ = "problem_details"
    __table_args__ = (
        CheckConstraint(
            "platform IN ('neetcode', 'leetcode')", name="problem_detail_platform_valid"
        ),
        CheckConstraint(
            "verification IN ('verified', 'partial', 'blocked')",
            name="problem_detail_verification_valid",
        ),
        CheckConstraint(
            "(verification = 'blocked') = (question IS NULL)",
            name="problem_detail_question_availability",
        ),
    )
    problem_id: Mapped[int] = mapped_column(ForeignKey("problems.id"), primary_key=True)
    platform: Mapped[str] = mapped_column(String(8), primary_key=True)
    platform_number: Mapped[int | None]
    source_url: Mapped[str] = mapped_column(Text)
    document_url: Mapped[str] = mapped_column(Text)
    document_revision: Mapped[str] = mapped_column(Text)
    verification: Mapped[str] = mapped_column(String(8))
    question: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    source_notes: Mapped[list[str]] = mapped_column(JSON)


class Progress(Base):
    __tablename__ = "progress"
    __table_args__ = (
        CheckConstraint(
            "status IN ('Not started', 'In progress', 'Unsolved', 'Solved')",
            name="progress_status_valid",
        ),
    )
    problem_id: Mapped[int] = mapped_column(ForeignKey("problems.id"), primary_key=True)
    status: Mapped[str] = mapped_column(String(12), server_default="Not started")
    needs_review: Mapped[bool] = mapped_column(Boolean, server_default=false())
    first_solved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class StatusChange(Base):
    __tablename__ = "status_changes"
    __table_args__ = (
        CheckConstraint("from_status <> to_status", name="status_change_is_change"),
    )
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    problem_id: Mapped[int] = mapped_column(ForeignKey("problems.id"), index=True)
    from_status: Mapped[str] = mapped_column(String(12))
    to_status: Mapped[str] = mapped_column(String(12))
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Practice(Base):
    __tablename__ = "practices"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    problem_id: Mapped[int] = mapped_column(ForeignKey("problems.id"), index=True)
    date: Mapped[date]


class Solution(Base):
    __tablename__ = "solutions"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    problem_id: Mapped[int] = mapped_column(ForeignKey("problems.id"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    language: Mapped[str] = mapped_column(String(40))
    approach: Mapped[str] = mapped_column(String(200))
    time_complexity: Mapped[str] = mapped_column(String(80))
    space_complexity: Mapped[str] = mapped_column(String(80))
    code: Mapped[str] = mapped_column(Text)
    thoughts: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(server_default=text("1"))


class OwnerSession(Base):
    __tablename__ = "owner_sessions"
    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class BrowserImport(Base):
    __tablename__ = "browser_imports"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
