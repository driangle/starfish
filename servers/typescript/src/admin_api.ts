/**
 * Control-plane HTTP REST API (protocol spec §26).
 *
 * A separate, out-of-band service — distinct from the `wss://…/starfish` data
 * plane — through which developers provision Projects ahead of time. Guarded by
 * a management (admin) key presented as `Authorization: Bearer <mgmt-key>`
 * (§26.2). This module owns only the `/admin/projects` CRUD envelope; the
 * durable state lives in the `ProjectStore`.
 */

import type http from "node:http";
import type { ProjectStore, ProjectInput, ProjectPatch } from "./project_store.js";

const PROJECTS_PATH = "/admin/projects";

/** Route and serve one `/admin` request. Assumes the caller has already checked
 * that a management key is configured. */
export function handleAdminRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  store: ProjectStore,
  managementKey: string,
): void {
  if (!isAuthorized(req, managementKey)) {
    sendJson(res, 401, { error: "unauthorized" });
    return;
  }

  const method = req.method ?? "GET";
  const path = url.pathname;

  if (path === PROJECTS_PATH) {
    if (method === "POST") {
      readJsonBody(req, res, (body) => createProject(res, store, body));
      return;
    }
    if (method === "GET") {
      sendJson(res, 200, store.list());
      return;
    }
    sendJson(res, 405, { error: "method_not_allowed" });
    return;
  }

  if (path.startsWith(`${PROJECTS_PATH}/`)) {
    const id = decodeURIComponent(path.slice(PROJECTS_PATH.length + 1));
    if (!id || id.includes("/")) {
      sendJson(res, 404, { error: "not_found" });
      return;
    }
    if (method === "GET") {
      readProject(res, store, id);
      return;
    }
    if (method === "PATCH") {
      readJsonBody(req, res, (body) => updateProject(res, store, id, body));
      return;
    }
    if (method === "DELETE") {
      deleteProject(res, store, id);
      return;
    }
    sendJson(res, 405, { error: "method_not_allowed" });
    return;
  }

  sendJson(res, 404, { error: "not_found" });
}

function createProject(res: http.ServerResponse, store: ProjectStore, body: unknown): void {
  const input = asProjectInput(body);
  if (!input) {
    sendJson(res, 400, { error: "invalid_body" });
    return;
  }

  const result = store.create(input);
  if (!result.ok) {
    // A reserved id (`"default"`) is a bad request; a taken id is a conflict.
    if (result.reason === "reserved") {
      sendJson(res, 400, { error: "reserved_id" });
    } else {
      sendJson(res, 409, { error: "conflict" });
    }
    return;
  }
  sendJson(res, 201, result.project);
}

function readProject(res: http.ServerResponse, store: ProjectStore, id: string): void {
  const project = store.get(id);
  if (!project) {
    sendJson(res, 404, { error: "not_found" });
    return;
  }
  sendJson(res, 200, project);
}

function updateProject(
  res: http.ServerResponse,
  store: ProjectStore,
  id: string,
  body: unknown,
): void {
  if (body === null || typeof body !== "object") {
    sendJson(res, 400, { error: "invalid_body" });
    return;
  }
  const updated = store.update(id, body as ProjectPatch);
  if (!updated) {
    sendJson(res, 404, { error: "not_found" });
    return;
  }
  sendJson(res, 200, updated);
}

function deleteProject(res: http.ServerResponse, store: ProjectStore, id: string): void {
  if (!store.delete(id)) {
    sendJson(res, 404, { error: "not_found" });
    return;
  }
  res.writeHead(204);
  res.end();
}

function isAuthorized(req: http.IncomingMessage, managementKey: string): boolean {
  const header = req.headers.authorization;
  if (!header) return false;
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  return header.slice(prefix.length) === managementKey;
}

/** A valid Project input needs at least a non-empty string `id`. */
function asProjectInput(body: unknown): ProjectInput | undefined {
  if (body === null || typeof body !== "object") return undefined;
  const id = (body as { id?: unknown }).id;
  if (typeof id !== "string" || id === "") return undefined;
  return body as ProjectInput;
}

function readJsonBody(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  onBody: (body: unknown) => void,
): void {
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    const raw = Buffer.concat(chunks).toString("utf8");
    if (raw === "") {
      onBody(undefined);
      return;
    }
    try {
      onBody(JSON.parse(raw));
    } catch {
      sendJson(res, 400, { error: "invalid_json" });
    }
  });
  req.on("error", () => sendJson(res, 400, { error: "read_error" }));
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(data);
}
