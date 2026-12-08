from datetime import datetime

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, JSON, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


class Employee(Base):
    __tablename__ = "employees"

    employee_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    employee_name: Mapped[str] = mapped_column(String(120), nullable=False)
    manager_employee_id: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    position_title: Mapped[str] = mapped_column(String(160), nullable=False)
    position_level: Mapped[str] = mapped_column(String(32), nullable=False)
    department: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    reports_to: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    dotted_line_to: Mapped[str | None] = mapped_column(String(120), nullable=True)
    employment_status: Mapped[str] = mapped_column(String(32), nullable=False)
    tenure_years: Mapped[float | None] = mapped_column(Float, nullable=True)
    age: Mapped[int | None] = mapped_column(Integer, nullable=True)
    gender: Mapped[str | None] = mapped_column(String(32), nullable=True)
    # Workforce "Email" (contact data only; never used to grant access). Also kept in the snapshot.
    email: Mapped[str | None] = mapped_column(String(254), nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true", index=True)
    # Workforce "OLT" flag (1 = OLT). Individual only: never inherited by reports, never grants access.
    olt: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    rating_overall_current: Mapped[float | None] = mapped_column(Float, nullable=True)
    rating_overall_calibrated: Mapped[float | None] = mapped_column(Float, nullable=True)
    rating_overall_last_year: Mapped[float | None] = mapped_column(Float, nullable=True)
    overall_summary_comments: Mapped[str | None] = mapped_column(Text, nullable=True)
    rating_values: Mapped[float | None] = mapped_column(Float, nullable=True)
    comments_values: Mapped[str | None] = mapped_column(Text, nullable=True)
    rating_team_leadership: Mapped[float | None] = mapped_column(Float, nullable=True)
    comments_team_leadership: Mapped[str | None] = mapped_column(Text, nullable=True)
    rationale: Mapped[str] = mapped_column(Text, nullable=False, default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    objectives: Mapped[list["Objective"]] = relationship(
        back_populates="employee", cascade="all, delete-orphan", order_by="Objective.sort_order"
    )
    events: Mapped[list["CalibrationEvent"]] = relationship(
        back_populates="employee", cascade="all, delete-orphan", order_by="CalibrationEvent.created_at.desc()"
    )


class Objective(Base):
    __tablename__ = "objectives"
    __table_args__ = (UniqueConstraint("employee_id", "sort_order", name="uq_objective_order"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    employee_id: Mapped[str] = mapped_column(ForeignKey("employees.employee_id"), nullable=False, index=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False)
    objective_name: Mapped[str] = mapped_column(String(200), nullable=False)
    rating: Mapped[float | None] = mapped_column(Float, nullable=True)
    comments: Mapped[str | None] = mapped_column(Text, nullable=True)

    employee: Mapped[Employee] = relationship(back_populates="objectives")


class CalibrationEvent(Base):
    __tablename__ = "calibration_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    employee_id: Mapped[str] = mapped_column(ForeignKey("employees.employee_id"), nullable=False, index=True)
    from_rating: Mapped[float | None] = mapped_column(Float, nullable=True)
    to_rating: Mapped[float | None] = mapped_column(Float, nullable=True)
    rationale: Mapped[str] = mapped_column(Text, nullable=False, default="")
    actor_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    session_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    cycle_id: Mapped[str | None] = mapped_column(ForeignKey("review_cycles.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    employee: Mapped[Employee] = relationship(back_populates="events")


class AppUser(Base):
    """Administrator-issued invitations bound to an immutable Entra identity."""

    __tablename__ = "app_users"
    __table_args__ = (UniqueConstraint("tenant_id", "object_id", name="uq_user_identity"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(36), nullable=False)
    object_id: Mapped[str] = mapped_column(String(36), nullable=False)
    # Plain employee ID, not a foreign key (upgrade 0015): it survives Reset data and reconnects when the same
    # employee is uploaded again. Without a current employee it grants no employee-data access.
    employee_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    # Administrator-controlled calibration lock, separate from deactivation: the account can still sign in,
    # view, filter and export, but cannot change ratings, rationale, reasons or review eligibility.
    calibration_locked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    invited_by: Mapped[str | None] = mapped_column(String(36), nullable=True)


class TeamGrant(Base):
    __tablename__ = "team_grants"
    __table_args__ = (UniqueConstraint("user_id", "manager_employee_id", name="uq_team_grant"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("app_users.id"), nullable=False)
    manager_employee_id: Mapped[str] = mapped_column(ForeignKey("employees.employee_id"), nullable=False)
    can_calibrate: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class CalibrationSession(Base):
    __tablename__ = "calibration_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    manager_employee_id: Mapped[str] = mapped_column(ForeignKey("employees.employee_id"), nullable=False)
    owner_id: Mapped[str] = mapped_column(ForeignKey("app_users.id"), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    cycle_id: Mapped[str | None] = mapped_column(ForeignKey("review_cycles.id"), nullable=True)


class SessionMember(Base):
    __tablename__ = "session_members"
    __table_args__ = (UniqueConstraint("session_id", "user_id", name="uq_session_member"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("calibration_sessions.id"), nullable=False)
    user_id: Mapped[str] = mapped_column(ForeignKey("app_users.id"), nullable=False)
    can_manage: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class SessionExclusion(Base):
    __tablename__ = "session_exclusions"
    __table_args__ = (UniqueConstraint("session_id", "employee_id", name="uq_session_exclusion"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("calibration_sessions.id"), nullable=False)
    employee_id: Mapped[str] = mapped_column(ForeignKey("employees.employee_id"), nullable=False)


class AccessAudit(Base):
    __tablename__ = "access_audit"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    actor_id: Mapped[str] = mapped_column(String(36), nullable=False)
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    target_id: Mapped[str] = mapped_column(String(80), nullable=False)
    detail: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SessionExclusionChoice(Base):
    __tablename__ = "session_exclusion_choices"

    session_id: Mapped[str] = mapped_column(ForeignKey("calibration_sessions.id"), primary_key=True)
    employee_id: Mapped[str] = mapped_column(ForeignKey("employees.employee_id"), primary_key=True)
    hide_self: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    team_employee_ids: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)


class ReviewCycle(Base):
    __tablename__ = "review_cycles"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False, unique=True)
    locked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    previous_cycle_id: Mapped[str | None] = mapped_column(ForeignKey("review_cycles.id"), nullable=True)
    target_distribution: Mapped[list[float] | None] = mapped_column(JSON, nullable=True)


class ImportBatch(Base):
    __tablename__ = "import_batches"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    cycle_id: Mapped[str] = mapped_column(ForeignKey("review_cycles.id"), nullable=False)
    source: Mapped[str] = mapped_column(String(20), nullable=False)
    workforce_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    pdp_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    actor_id: Mapped[str] = mapped_column(String(36), nullable=False)
    summary: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PrototypeAssessment(Base):
    """Synthetic-only snapshot; deliberately separate from the real-data model."""
    __tablename__ = "prototype_assessments"

    employee_id: Mapped[str] = mapped_column(ForeignKey("employees.employee_id"), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON, nullable=False)


class AppDataState(Base):
    __tablename__ = "app_data_state"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    active_cycle_id: Mapped[str | None] = mapped_column(ForeignKey("review_cycles.id"), nullable=True)
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class EmployeeIdentity(Base):
    """Administrator-imported link from an employee to their Microsoft Entra user object ID.

    A mapping never grants access, a role or HR team permissions: app_users is the only source of access.
    Workforce uploads never touch this table."""

    __tablename__ = "employee_identities"
    __table_args__ = (UniqueConstraint("tenant_id", "object_id", name="uq_employee_identity_object"),)

    # Plain employee ID, not a foreign key (upgrade 0015): kept through Reset data for relinking.
    employee_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(36), nullable=False)
    object_id: Mapped[str] = mapped_column(String(36), nullable=False)
    updated_by: Mapped[str | None] = mapped_column(String(36), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class WorkforceSnapshot(Base):
    __tablename__ = "workforce_snapshots"
    employee_id: Mapped[str] = mapped_column(ForeignKey("employees.employee_id"), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON, nullable=False)
    batch_id: Mapped[str] = mapped_column(ForeignKey("import_batches.id"), nullable=False)


class EmployeeAssessment(Base):
    __tablename__ = "employee_assessments"
    __table_args__ = (UniqueConstraint("employee_id", "cycle_id", name="uq_assessment_cycle"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    employee_id: Mapped[str] = mapped_column(ForeignKey("employees.employee_id"), nullable=False, index=True)
    cycle_id: Mapped[str] = mapped_column(ForeignKey("review_cycles.id"), nullable=False, index=True)
    source: Mapped[dict] = mapped_column(JSON, nullable=False)
    calibrated_rating: Mapped[float | None] = mapped_column(Float, nullable=True)
    rationale: Mapped[str] = mapped_column(Text, nullable=False, default="")
    moderated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    review_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    batch_id: Mapped[str] = mapped_column(ForeignKey("import_batches.id"), nullable=False)


class CycleWorkforceSnapshot(Base):
    __tablename__ = "cycle_workforce_snapshots"
    cycle_id: Mapped[str] = mapped_column(ForeignKey("review_cycles.id"), primary_key=True)
    employee_id: Mapped[str] = mapped_column(ForeignKey("employees.employee_id"), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON, nullable=False)
    batch_id: Mapped[str] = mapped_column(ForeignKey("import_batches.id"), nullable=False)


class StagedImport(Base):
    __tablename__ = "staged_imports"
    batch_id: Mapped[str] = mapped_column(ForeignKey("import_batches.id"), primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    data: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    baseline_revision: Mapped[int] = mapped_column(Integer, nullable=False)


class ImportRun(Base):
    """One validated Workforce population and all selected review years."""
    __tablename__ = "import_runs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    actor_id: Mapped[str] = mapped_column(String(36), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    baseline_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    summary: Mapped[dict] = mapped_column(JSON, nullable=False)
    data: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ReviewDecision(Base):
    """Manual decisions survive replacement of imported assessments."""
    __tablename__ = "review_decisions"
    cycle_id: Mapped[str] = mapped_column(ForeignKey("review_cycles.id"), primary_key=True)
    employee_id: Mapped[str] = mapped_column(ForeignKey("employees.employee_id"), primary_key=True)
    excluded: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    exclusion_reason: Mapped[str] = mapped_column(String(120), default="")
    rationale_reason: Mapped[str] = mapped_column(String(60), default="")


class PublishedContent(Base):
    __tablename__ = "published_content"
    key: Mapped[str] = mapped_column(String(30), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON, nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
