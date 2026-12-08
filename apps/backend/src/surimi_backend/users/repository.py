"""SQL for users and identities."""

from __future__ import annotations

import re
import uuid
from typing import Literal

from sqlalchemy import ColumnElement, Text, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import JSONB, array
from sqlalchemy.ext.asyncio import AsyncSession

from surimi_backend.audit.models import AuditEvent
from surimi_backend.auth.models import LoginEvent
from surimi_backend.experiments.models import FINAL_STATES, Experiment
from surimi_backend.hcr.models import HcrConfiguration
from surimi_backend.users.models import Identity, Role, RoleSource, User

# Keys of audit details about a user that hold their personal data
# (user.created, user.updated); removed when the user is deleted (ADR 0013).
PERSONAL_AUDIT_KEYS = ("username", "email", "first_name", "last_name", "display_name")

UserSort = Literal[
    "created_at",
    "-created_at",
    "username",
    "-username",
    "last_name",
    "-last_name",
    "last_login_at",
    "-last_login_at",
]


async def get(db: AsyncSession, user_id: uuid.UUID) -> User | None:
    user = await db.get(User, user_id)
    return user if user is not None and user.deleted_at is None else None


async def get_by_login(db: AsyncSession, login: str) -> User | None:
    """By e-mail or username, case-insensitive (uses the lower() indexes)."""
    needle = login.strip().lower()
    statement = select(User).where(
        or_(func.lower(User.email) == needle, func.lower(User.username) == needle),
        User.deleted_at.is_(None),
    )
    return (await db.execute(statement)).scalars().first()


async def email_taken(db: AsyncSession, email: str, *, excluding: uuid.UUID | None = None) -> bool:
    """Case-insensitive; deleted users count, but deleting replaces their
    address with a placeholder (ADR 0013), so the original is free again."""
    statement = select(func.count()).where(func.lower(User.email) == email.strip().lower())
    if excluding is not None:
        statement = statement.where(User.id != excluding)
    return bool(await db.scalar(statement))


async def username_taken(db: AsyncSession, username: str) -> bool:
    """Case-insensitive; deleted users count, but deleting replaces their
    username with a placeholder (ADR 0013), so the original is free again."""
    count = await db.scalar(
        select(func.count()).where(func.lower(User.username) == username.strip().lower())
    )
    return bool(count)


async def count_active_admins(db: AsyncSession, *, excluding: uuid.UUID | None = None) -> int:
    statement = select(func.count()).where(
        User.role == Role.ADMIN, User.is_active.is_(True), User.deleted_at.is_(None)
    )
    if excluding is not None:
        statement = statement.where(User.id != excluding)
    return int(await db.scalar(statement) or 0)


async def free_username(db: AsyncSession, wanted: str) -> str:
    """A free username based on `wanted` (SSO users): safe characters only,
    with a number appended when taken."""
    base = re.sub(r"[^A-Za-z0-9._-]", "", wanted)[:40] or "user"
    if len(base) < 3:
        base = f"{base}user"
    candidate, n = base, 1
    while await username_taken(db, candidate):
        n += 1
        candidate = f"{base}{n}"
    return candidate


def matches(q: str) -> ColumnElement[bool]:
    """Part of the e-mail, username or a name, case-insensitive."""
    pattern = f"%{q.strip().lower()}%"
    return or_(
        func.lower(User.email).like(pattern),
        func.lower(User.username).like(pattern),
        func.lower(User.display_name).like(pattern),
        func.lower(func.coalesce(User.first_name, "")).like(pattern),
        func.lower(func.coalesce(User.last_name, "")).like(pattern),
    )


async def list_users(
    db: AsyncSession,
    *,
    q: str | None,
    role: Role | None,
    role_source: RoleSource | None,
    active: bool | None,
    page: int,
    size: int,
    sort: UserSort,
) -> tuple[list[User], int]:
    conditions: list[ColumnElement[bool]] = [User.deleted_at.is_(None)]
    if q:
        conditions.append(matches(q))
    if role is not None:
        conditions.append(User.role == role)
    if role_source is not None:
        conditions.append(User.role_source == role_source)
    if active is not None:
        conditions.append(User.is_active.is_(active))
    total = int(await db.scalar(select(func.count()).select_from(User).where(*conditions)) or 0)
    column = getattr(User, sort.lstrip("-"))
    order = column.desc().nulls_last() if sort.startswith("-") else column.asc().nulls_last()
    statement = (
        select(User)
        .where(*conditions)
        .order_by(order, User.id)
        .offset((page - 1) * size)
        .limit(size)
    )
    return list((await db.execute(statement)).scalars()), total


async def find_identity(db: AsyncSession, provider: str, subject: str) -> Identity | None:
    statement = select(Identity).where(Identity.provider == provider, Identity.subject == subject)
    return (await db.execute(statement)).scalar_one_or_none()


async def unfinished_experiments(db: AsyncSession, user_id: uuid.UUID) -> int:
    """The user's experiments that are queued or on the controller."""
    count = await db.scalar(
        select(func.count()).where(
            Experiment.owner_id == user_id,
            Experiment.status.not_in(FINAL_STATES),
            Experiment.deleted_at.is_(None),
        )
    )
    return int(count or 0)


async def remove_personal_data(db: AsyncSession, user_id: uuid.UUID) -> None:
    """For a deleted user (ADR 0013): sign-in identities and saved HCR
    configurations go, IPs and browsers of their sign-ins are nulled, and the
    personal keys leave the details of audit events about them. Rows that
    count (sign-ins, experiments, audit) keep the user id."""
    await db.execute(delete(Identity).where(Identity.user_id == user_id))
    await db.execute(delete(HcrConfiguration).where(HcrConfiguration.owner_id == user_id))
    await db.execute(
        update(LoginEvent)
        .where(
            LoginEvent.user_id == user_id,
            (LoginEvent.ip.is_not(None)) | (LoginEvent.user_agent.is_not(None)),
        )
        .values(ip=None, user_agent=None)
    )
    await db.execute(
        update(AuditEvent)
        .where(
            AuditEvent.target_type == "user",
            AuditEvent.target_id == str(user_id),
            AuditEvent.details.is_not(None),
        )
        .values(
            details=AuditEvent.details.op("-", return_type=JSONB)(
                array(PERSONAL_AUDIT_KEYS, type_=Text)
            )
        )
    )
