"""Record known manual status dates without inventing historical dates."""

import sqlalchemy as sa
from alembic import op

revision = "b4f62d81a903"
down_revision = "95b315a708de"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("progress", sa.Column("first_solved_at", sa.DateTime(timezone=True)))
    op.add_column(
        "progress", sa.Column("status_changed_at", sa.DateTime(timezone=True))
    )
    op.create_table(
        "status_changes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "problem_id", sa.Integer(), sa.ForeignKey("problems.id"), nullable=False
        ),
        sa.Column("from_status", sa.String(12), nullable=False),
        sa.Column("to_status", sa.String(12), nullable=False),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("from_status <> to_status", name="status_change_is_change"),
    )
    op.create_index("ix_status_changes_problem_id", "status_changes", ["problem_id"])


def downgrade() -> None:
    op.drop_table("status_changes")
    op.drop_column("progress", "status_changed_at")
    op.drop_column("progress", "first_solved_at")
