import createClient from "openapi-fetch";
import type { paths, components } from "./schema";
import { observeFetch } from "../shared/telemetry";

export type ApiWorkspace = components["schemas"]["Workspace"];
export type BrowserImport = components["schemas"]["ImportPayload"];
export type ApiSolution = components["schemas"]["SolutionView"];

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const api = createClient<paths>({
  fetch: observeFetch(fetch),
  headers: { "X-Patterna-Request": "1" },
});
api.use({
  onRequest({ request, schemaPath }) {
    const bulk =
      schemaPath.startsWith("/api/data/") ||
      schemaPath === "/api/browser-import";
    return new Request(request, {
      signal: AbortSignal.any([
        request.signal,
        AbortSignal.timeout(bulk ? 120_000 : 30_000),
      ]),
      redirect: "error",
    });
  },
  async onResponse({ request, schemaPath, response }) {
    // 202 and 206 do not prove a completed mutation or a complete read.
    if (response.ok) {
      const noContent =
        request.method === "DELETE" || schemaPath === "/api/session";
      if (response.status !== (noContent ? 204 : 200))
        throw new Error("Unexpected API status");
      return;
    }
    const body: unknown = await response
      .clone()
      .json()
      .catch(() => null);
    const detail =
      body && typeof body === "object" && "detail" in body ? body.detail : null;
    const message =
      typeof detail === "string"
        ? detail
        : response.status === 422
          ? "Check the required fields, dates and text lengths."
          : "Patterna could not complete the request.";
    throw new ApiError(
      response.status,
      response.status >= 500 && response.status !== 503
        ? "Patterna is temporarily unavailable. Try again."
        : message,
    );
  },
});

export function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "The server could not be reached. Try again.";
}

export async function loadWorkspace(
  signal?: AbortSignal,
): Promise<ApiWorkspace> {
  const { data } = await api.GET("/api/workspace", {
    signal,
    params: { query: { include_solutions: false } },
  });
  requireWorkspace(data);
  return data;
}

export function requireWorkspace(
  data: ApiWorkspace | undefined,
): asserts data is ApiWorkspace {
  if (!Array.isArray(data?.problems) || !Array.isArray(data.solutions))
    throw new Error("Missing workspace");
}
