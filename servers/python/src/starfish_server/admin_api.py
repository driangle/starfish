"""Control-plane HTTP REST API (protocol spec §26).

A separate, out-of-band service — distinct from the ``/starfish`` data plane —
through which developers provision Projects ahead of time. Guarded by a
management (admin) key presented as ``Authorization: Bearer <mgmt-key>`` (§26.2).

This module owns only the ``/admin/projects`` CRUD envelope as a
transport-agnostic function; the durable state lives in the ``ProjectStore`` and
the actual socket handling lives in ``admin_server``.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from .keys import DEFAULT_PROJECT
from .project_store import ProjectStore

PROJECTS_PATH = "/admin/projects"


@dataclass
class AdminResponse:
    status: int
    # JSON-serializable body, or None for an empty body (e.g. 204).
    body: Any = None


def handle_admin_request(
    store: ProjectStore,
    management_key: str,
    method: str,
    path: str,
    auth_header: str | None,
    body: Any,
) -> AdminResponse:
    """Route and serve one ``/admin`` request. ``body`` is the parsed JSON body
    (or None). Assumes the caller has already checked that a management key is
    configured."""
    if not _is_authorized(auth_header, management_key):
        return AdminResponse(401, {"error": "unauthorized"})

    if path == PROJECTS_PATH:
        if method == "POST":
            return _create_project(store, body)
        if method == "GET":
            return AdminResponse(200, [p.to_dict() for p in store.list()])
        return AdminResponse(405, {"error": "method_not_allowed"})

    if path.startswith(PROJECTS_PATH + "/"):
        project_id = path[len(PROJECTS_PATH) + 1 :]
        if not project_id or "/" in project_id:
            return AdminResponse(404, {"error": "not_found"})
        if method == "GET":
            return _read_project(store, project_id)
        if method == "PATCH":
            return _update_project(store, project_id, body)
        if method == "DELETE":
            return _delete_project(store, project_id)
        return AdminResponse(405, {"error": "method_not_allowed"})

    return AdminResponse(404, {"error": "not_found"})


def _create_project(store: ProjectStore, body: Any) -> AdminResponse:
    if not isinstance(body, dict):
        return AdminResponse(400, {"error": "invalid_body"})
    project_id = body.get("id")
    if not isinstance(project_id, str) or project_id == "":
        return AdminResponse(400, {"error": "invalid_body"})

    created = store.create(body)
    if created is None:
        # A reserved id (``"default"``) is a bad request; a taken id is a conflict.
        if project_id == DEFAULT_PROJECT:
            return AdminResponse(400, {"error": "reserved_id"})
        if store.get(project_id) is not None:
            return AdminResponse(409, {"error": "conflict"})
        return AdminResponse(400, {"error": "invalid_body"})
    return AdminResponse(201, created.to_dict())


def _read_project(store: ProjectStore, project_id: str) -> AdminResponse:
    project = store.get(project_id)
    if project is None:
        return AdminResponse(404, {"error": "not_found"})
    return AdminResponse(200, project.to_dict())


def _update_project(store: ProjectStore, project_id: str, body: Any) -> AdminResponse:
    if not isinstance(body, dict):
        return AdminResponse(400, {"error": "invalid_body"})
    updated = store.update(project_id, body)
    if updated is None:
        return AdminResponse(404, {"error": "not_found"})
    return AdminResponse(200, updated.to_dict())


def _delete_project(store: ProjectStore, project_id: str) -> AdminResponse:
    if not store.delete(project_id):
        return AdminResponse(404, {"error": "not_found"})
    return AdminResponse(204, None)


def _is_authorized(auth_header: str | None, management_key: str) -> bool:
    if not auth_header:
        return False
    prefix = "Bearer "
    if not auth_header.startswith(prefix):
        return False
    return auth_header[len(prefix) :] == management_key
