"""User management by admins, against PostgreSQL (ADR 0005). Each rule is
checked as an admin, and the endpoints as a member (forbidden)."""

from __future__ import annotations

import uuid
from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient

from surimi_backend.users.models import Role, RoleSource, User
from tests.conftest import bearer, login

pytestmark = pytest.mark.integration

NEW_USER = {
    "email": "nikos@example.org",
    "username": "nikos",
    "first_name": "Nikos",
    "last_name": "Papadopoulos",
    "role": "member",
    "temporary_password": "first-sign-in-2026",
}


@pytest.fixture
def admin(api: TestClient, users: Callable[..., User]) -> dict[str, str]:
    users("chief", Role.ADMIN)
    return bearer(api, "chief")


def test_members_cannot_use_admin_endpoints(api: TestClient, users: Callable[..., User]) -> None:
    target = users("maria.k")
    headers = bearer(api, "maria.k")
    calls = [
        api.get("/api/v1/admin/users", headers=headers),
        api.post("/api/v1/admin/users", json=NEW_USER, headers=headers),
        api.get(f"/api/v1/admin/users/{target.id}", headers=headers),
        api.patch(f"/api/v1/admin/users/{target.id}", json={"role": "admin"}, headers=headers),
        api.post(
            f"/api/v1/admin/users/{target.id}/reset-password",
            json={"temporary_password": "x" * 20},
            headers=headers,
        ),
        api.delete(f"/api/v1/admin/users/{target.id}", headers=headers),
    ]
    assert [c.status_code for c in calls] == [403] * 6


def test_admin_creates_a_user_who_must_change_the_password(
    api: TestClient, admin: dict[str, str], sql: Callable[..., list[Any]]
) -> None:
    created = api.post("/api/v1/admin/users", json=NEW_USER, headers=admin)
    assert created.status_code == 201, created.text
    body = created.json()
    assert (body["username"], body["role"], body["role_source"], body["must_change_password"]) == (
        "nikos", "member", "local", True,
    )  # fmt: skip
    api.cookies.clear()
    assert login(api, "nikos", "first-sign-in-2026").json()["must_change_password"] is True
    assert sql(
        "SELECT action, actor_id IS NOT NULL, details->>'must_change_password' FROM audit_events "
        "WHERE action = 'user.created' AND target_id = :t",
        t=body["id"],
    ) == [("user.created", True, "true")]


def test_admin_creates_a_user_who_keeps_the_password(
    api: TestClient, admin: dict[str, str], sql: Callable[..., list[Any]]
) -> None:
    created = api.post(
        "/api/v1/admin/users", json=NEW_USER | {"must_change_password": False}, headers=admin
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["must_change_password"] is False
    api.cookies.clear()
    assert login(api, "nikos", "first-sign-in-2026").json()["must_change_password"] is False
    # the user can work at once: no password change is demanded first
    assert (
        api.get("/api/v1/auth/me", headers=bearer(api, "nikos", "first-sign-in-2026")).status_code
        == 200
    )
    assert sql(
        "SELECT details->>'must_change_password' FROM audit_events "
        "WHERE action = 'user.created' AND target_id = :t",
        t=body["id"],
    ) == [("false",)]


@pytest.mark.parametrize(
    ("change", "field"),
    [({"email": "CHIEF@example.org"}, "email"), ({"username": "Chief"}, "username")],
)
def test_duplicates_are_refused_case_insensitively(
    api: TestClient, admin: dict[str, str], change: dict[str, str], field: str
) -> None:
    response = api.post("/api/v1/admin/users", json=NEW_USER | change, headers=admin)
    assert response.status_code == 409
    assert response.json()["error"]["details"] == {"field": field}


def test_weak_or_invalid_input_is_refused(api: TestClient, admin: dict[str, str]) -> None:
    weak = api.post(
        "/api/v1/admin/users", json=NEW_USER | {"temporary_password": "nikos-123456"}, headers=admin
    )
    assert weak.status_code == 422
    assert weak.json()["error"]["code"] == "weak_password"
    for bad in (
        {"email": "not-an-email"},
        {"username": "a"},
        {"username": "with space"},
        {"role": "owner"},
        {"first_name": ""},
        {"last_name": "x" * 101},
    ):
        assert (
            api.post("/api/v1/admin/users", json=NEW_USER | bad, headers=admin).status_code == 422
        ), bad


@pytest.mark.parametrize("missing", ["first_name", "last_name"])
def test_local_users_need_first_and_last_name(
    api: TestClient, admin: dict[str, str], missing: str
) -> None:
    body = {k: v for k, v in NEW_USER.items() if k != missing}
    assert api.post("/api/v1/admin/users", json=body, headers=admin).status_code == 422


def test_display_name_defaults_to_first_and_last_and_follows_them(
    api: TestClient, admin: dict[str, str]
) -> None:
    created = api.post("/api/v1/admin/users", json=NEW_USER, headers=admin).json()
    assert (created["display_name"], created["account"]) == ("Nikos Papadopoulos", "local")
    renamed = api.patch(
        f"/api/v1/admin/users/{created['id']}", json={"last_name": "Pappas"}, headers=admin
    ).json()
    assert (renamed["last_name"], renamed["display_name"]) == ("Pappas", "Nikos Pappas")
    chosen = api.patch(
        f"/api/v1/admin/users/{created['id']}", json={"display_name": "Nick"}, headers=admin
    ).json()
    assert chosen["display_name"] == "Nick"
    kept = api.patch(
        f"/api/v1/admin/users/{created['id']}", json={"first_name": "Nikolaos"}, headers=admin
    ).json()
    assert (kept["first_name"], kept["display_name"]) == ("Nikolaos", "Nick")
    found = api.get("/api/v1/admin/users", params={"q": "pappa"}, headers=admin).json()
    assert [u["username"] for u in found["items"]] == ["nikos"]


def test_sso_users_profile_is_read_only(
    api: TestClient,
    admin: dict[str, str],
    users: Callable[..., User],
    sql: Callable[..., list[Any]],
) -> None:
    target = users("sso.only")
    sql("UPDATE users SET password_hash = NULL WHERE id = :id", id=str(target.id))
    response = api.patch(
        f"/api/v1/admin/users/{target.id}", json={"first_name": "Other"}, headers=admin
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "profile_managed_by_provider"
    assert api.get(f"/api/v1/admin/users/{target.id}", headers=admin).json()["account"] == "sso"


def test_list_filters_and_pages(
    api: TestClient, admin: dict[str, str], users: Callable[..., User]
) -> None:
    for name in ("anna", "bob", "carol"):
        users(name)
    everyone = api.get("/api/v1/admin/users", params={"sort": "username"}, headers=admin).json()
    assert [u["username"] for u in everyone["items"]] == ["anna", "bob", "carol", "chief"]
    assert everyone["total"] == 4
    admins = api.get("/api/v1/admin/users", params={"role": "admin"}, headers=admin).json()
    assert [u["username"] for u in admins["items"]] == ["chief"]
    found = api.get("/api/v1/admin/users", params={"q": "CAR"}, headers=admin).json()
    assert [u["username"] for u in found["items"]] == ["carol"]
    page2 = api.get(
        "/api/v1/admin/users", params={"sort": "username", "size": 3, "page": 2}, headers=admin
    ).json()
    assert ([u["username"] for u in page2["items"]], page2["total"]) == (["chief"], 4)


def test_change_role_and_audit(
    api: TestClient,
    admin: dict[str, str],
    users: Callable[..., User],
    sql: Callable[..., list[Any]],
) -> None:
    target = users("maria.k")
    response = api.patch(f"/api/v1/admin/users/{target.id}", json={"role": "admin"}, headers=admin)
    assert response.status_code == 200
    assert response.json()["role"] == "admin"
    [(details,)] = sql("SELECT details FROM audit_events WHERE action = 'user.updated'")
    assert details == {"role": {"from": "member", "to": "admin"}}


def test_roles_managed_by_sso_cannot_be_edited(
    api: TestClient, admin: dict[str, str], users: Callable[..., User]
) -> None:
    target = users("sso.user", role_source=RoleSource.IDP)
    response = api.patch(f"/api/v1/admin/users/{target.id}", json={"role": "admin"}, headers=admin)
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "role_managed_by_provider"
    # deactivating them is still allowed
    assert (
        api.patch(
            f"/api/v1/admin/users/{target.id}", json={"is_active": False}, headers=admin
        ).status_code
        == 200
    )


def test_deactivation_ends_the_users_sessions(
    api: TestClient, admin: dict[str, str], users: Callable[..., User]
) -> None:
    target = users("maria.k")
    their_session = bearer(api, "maria.k")
    assert api.get("/api/v1/auth/me", headers=their_session).status_code == 200
    assert (
        api.patch(
            f"/api/v1/admin/users/{target.id}", json={"is_active": False}, headers=admin
        ).status_code
        == 200
    )
    assert api.get("/api/v1/auth/me", headers=their_session).status_code == 401
    assert login(api, "maria.k").status_code == 403


def test_admins_cannot_lock_themselves_or_the_system_out(
    api: TestClient, admin: dict[str, str]
) -> None:
    me = api.get("/api/v1/auth/me", headers=admin).json()["id"]
    self_off = api.patch(f"/api/v1/admin/users/{me}", json={"is_active": False}, headers=admin)
    assert self_off.status_code == 422
    last = api.patch(f"/api/v1/admin/users/{me}", json={"role": "member"}, headers=admin)
    assert last.status_code == 409
    assert last.json()["error"]["code"] == "last_admin"


def test_with_two_admins_one_may_step_down(
    api: TestClient, admin: dict[str, str], users: Callable[..., User]
) -> None:
    users("second", Role.ADMIN)
    me = api.get("/api/v1/auth/me", headers=admin).json()["id"]
    assert (
        api.patch(f"/api/v1/admin/users/{me}", json={"role": "member"}, headers=admin).status_code
        == 200
    )
    # the change takes effect at once: the same token no longer reaches admin endpoints
    assert api.get("/api/v1/admin/users", headers=admin).status_code == 403


def test_reset_password(
    api: TestClient,
    admin: dict[str, str],
    users: Callable[..., User],
    sql: Callable[..., list[Any]],
) -> None:
    target = users("maria.k")
    their_session = bearer(api, "maria.k")
    response = api.post(
        f"/api/v1/admin/users/{target.id}/reset-password",
        json={"temporary_password": "reset-by-admin-2026"},
        headers=admin,
    )
    assert response.status_code == 204
    assert api.get("/api/v1/auth/me", headers=their_session).status_code == 401
    api.cookies.clear()
    assert login(api, "maria.k", "reset-by-admin-2026").json()["must_change_password"] is True
    assert sql(
        "SELECT details->>'must_change_password' FROM audit_events WHERE action = 'user.password_reset'"
    ) == [("true",)]


def test_reset_password_the_user_keeps(
    api: TestClient,
    admin: dict[str, str],
    users: Callable[..., User],
    sql: Callable[..., list[Any]],
) -> None:
    target = users("maria.k", must_change_password=True)
    their_session = bearer(api, "maria.k")
    response = api.post(
        f"/api/v1/admin/users/{target.id}/reset-password",
        json={"temporary_password": "reset-by-admin-2026", "must_change_password": False},
        headers=admin,
    )
    assert response.status_code == 204
    # sessions still end, whatever the choice
    assert api.get("/api/v1/auth/me", headers=their_session).status_code == 401
    api.cookies.clear()
    # a pending password change is cleared too
    assert login(api, "maria.k", "reset-by-admin-2026").json()["must_change_password"] is False
    assert sql(
        "SELECT details->>'must_change_password' FROM audit_events WHERE action = 'user.password_reset'"
    ) == [("false",)]


def test_sso_only_users_have_no_password_to_reset(
    api: TestClient,
    admin: dict[str, str],
    users: Callable[..., User],
    sql: Callable[..., list[Any]],
) -> None:
    target = users("sso.only")
    sql("UPDATE users SET password_hash = NULL WHERE id = :id", id=str(target.id))
    response = api.post(
        f"/api/v1/admin/users/{target.id}/reset-password",
        json={"temporary_password": "reset-by-admin-2026"},
        headers=admin,
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "no_local_password"


def test_unknown_user_is_404(api: TestClient, admin: dict[str, str]) -> None:
    missing = "00000000-0000-0000-0000-000000000000"
    assert api.get(f"/api/v1/admin/users/{missing}", headers=admin).status_code == 404
    assert (
        api.patch(
            f"/api/v1/admin/users/{missing}", json={"role": "admin"}, headers=admin
        ).status_code
        == 404
    )


# --- delete (ADR 0013) --------------------------------------------------------------


def add_experiment(sql: Callable[..., list[Any]], owner_id: uuid.UUID, status: str) -> None:
    sql(
        "INSERT INTO experiments (id, owner_id, name, scenario_name, request, protocol_version,"
        " status, is_mse_run, pods_required, queued_at)"
        " VALUES (:id, :owner, :name, 'aegean_sea', '{}'::jsonb, '1.4.0',"
        " CAST(:status AS experiment_status), false, 1, now())",
        id=uuid.uuid4(),
        owner=owner_id,
        name=f"{status} run",
        status=status,
    )


def test_delete_removes_personal_data_and_keeps_the_row(
    api: TestClient,
    admin: dict[str, str],
    users: Callable[..., User],
    sql: Callable[..., list[Any]],
) -> None:
    created = api.post("/api/v1/admin/users", json=NEW_USER, headers=admin).json()
    target = uuid.UUID(created["id"])
    api.patch(f"/api/v1/admin/users/{target}", json={"first_name": "Nik"}, headers=admin)
    sql(
        "INSERT INTO login_events (user_id, method, result, ip, user_agent)"
        " VALUES (:u, 'password', 'success', '192.0.2.1', 'agent')",
        u=target,
    )
    sql(
        "INSERT INTO identities (id, user_id, provider, subject, email, email_verified)"
        " VALUES (:id, :u, 'keycloak', 'sub-1', 'nikos@example.org', true)",
        id=uuid.uuid4(),
        u=target,
    )
    sql(
        "INSERT INTO hcr_configurations (id, owner_id, scenario_name, name, rules)"
        " VALUES (:id, :u, 'aegean_sea', 'mine', '[]'::jsonb)",
        id=uuid.uuid4(),
        u=target,
    )
    add_experiment(sql, target, "completed")
    their_session = bearer(api, "nikos", "first-sign-in-2026")
    [(sign_ins,)] = sql("SELECT count(*) FROM login_events WHERE user_id = :u", u=target)

    response = api.delete(f"/api/v1/admin/users/{target}", headers=admin)
    assert response.status_code == 204, response.text

    # the row stays, anonymised; no way to sign in
    [row] = sql(
        "SELECT email, username, first_name, last_name, display_name, password_hash,"
        " is_active, deleted_at IS NOT NULL FROM users WHERE id = :id",
        id=target,
    )
    assert row == (
        f"deleted-{target.hex}@deleted.invalid", f"deleted-{target.hex}",
        None, None, "Deleted user", None, False, True,
    )  # fmt: skip
    assert sql("SELECT count(*) FROM identities WHERE user_id = :u", u=target) == [(0,)]
    assert sql("SELECT count(*) FROM hcr_configurations WHERE owner_id = :u", u=target) == [(0,)]
    # sign-ins and experiments still count, without IPs or browsers
    assert sql(
        "SELECT count(*), count(ip), count(user_agent) FROM login_events WHERE user_id = :u",
        u=target,
    ) == [(sign_ins, 0, 0)]
    assert sql("SELECT count(*) FROM experiments WHERE owner_id = :u", u=target) == [(1,)]
    # audit: who deleted, no personal data left about the user
    assert sql(
        "SELECT actor_id IS NOT NULL, details->>'role' FROM audit_events WHERE action = 'user.deleted'"
    ) == [(True, "member")]
    details = sql("SELECT details::text FROM audit_events WHERE target_id = :t", t=str(target))
    assert details
    assert all("nikos" not in d.lower() and "Nik" not in d for (d,) in details)
    # the session ended; the user is gone from the API
    assert api.get("/api/v1/auth/me", headers=their_session).status_code == 401
    api.cookies.clear()
    assert login(api, "nikos", "first-sign-in-2026").status_code == 401
    assert api.get(f"/api/v1/admin/users/{target}", headers=admin).status_code == 404
    assert api.delete(f"/api/v1/admin/users/{target}", headers=admin).status_code == 404
    listed = api.get("/api/v1/admin/users", headers=admin).json()
    assert str(target) not in {u["id"] for u in listed["items"]}
    # the e-mail and username are free again
    again = api.post("/api/v1/admin/users", json=NEW_USER, headers=admin)
    assert again.status_code == 201, again.text


def test_cannot_delete_yourself(
    api: TestClient, admin: dict[str, str], sql: Callable[..., list[Any]]
) -> None:
    [(me,)] = sql("SELECT id FROM users WHERE username = 'chief'")
    response = api.delete(f"/api/v1/admin/users/{me}", headers=admin)
    assert response.status_code == 422
    assert sql("SELECT deleted_at FROM users WHERE id = :id", id=me) == [(None,)]


@pytest.mark.parametrize("status", ["queued", "running"])
def test_cannot_delete_a_user_with_unfinished_experiments(
    api: TestClient,
    admin: dict[str, str],
    users: Callable[..., User],
    sql: Callable[..., list[Any]],
    status: str,
) -> None:
    target = users("maria.k")
    add_experiment(sql, target.id, status)
    add_experiment(sql, target.id, "cancelled")
    response = api.delete(f"/api/v1/admin/users/{target.id}", headers=admin)
    assert response.status_code == 409
    error = response.json()["error"]
    assert (error["code"], error["details"]) == (
        "user_has_unfinished_experiments",
        {"unfinished_experiments": 1},
    )
    assert sql("SELECT deleted_at FROM users WHERE id = :id", id=target.id) == [(None,)]
