import { api, ApiError } from "../../api/client";
import type { ApiSolution } from "../../api/client";
import { sameContent } from "./solutions";
import type { SolutionDraft } from "./solutions";

const timeout = () => AbortSignal.timeout(30_000);

export async function readSolutions(problemId: number) {
  const { data } = await api.GET("/api/problems/{problem_id}/solutions", {
    params: { path: { problem_id: problemId } },
    signal: timeout(),
    cache: "no-store",
  });
  if (
    !Array.isArray(data) ||
    data.some((row) => row.problemId !== problemId || !row.id)
  )
    throw new Error("Invalid solution list");
  return data;
}

// Transport and server errors can occur after commit. Read once without
// replaying a write. Explicit validation and version conflicts stay errors.
async function reconcile(problemId: number, id: string, failure: unknown) {
  if (failure instanceof ApiError && failure.status < 500) throw failure;
  const rows = await readSolutions(problemId);
  return rows.find((row) => row.id === id);
}

export async function saveSolution(
  problemId: number,
  id: string,
  draft: SolutionDraft,
  version: number,
) {
  function matches(row: ApiSolution | undefined): row is ApiSolution {
    return (
      row?.id === id &&
      row.problemId === problemId &&
      row.version > 0 &&
      (row.version === version || row.version === version + 1) &&
      sameContent(draft, row)
    );
  }

  try {
    const { data } = await api.PUT(
      "/api/problems/{problem_id}/solutions/{solution_id}",
      {
        params: { path: { problem_id: problemId, solution_id: id } },
        body: { ...draft, version },
        signal: timeout(),
      },
    );
    if (!matches(data)) throw new Error("Unexpected solution receipt");
    return data;
  } catch (failure) {
    const saved = await reconcile(problemId, id, failure);
    if (!matches(saved)) throw failure;
    return saved;
  }
}

export async function deleteSolution({ problemId, id, version }: ApiSolution) {
  try {
    const { response } = await api.DELETE(
      "/api/problems/{problem_id}/solutions/{solution_id}",
      {
        params: {
          path: { problem_id: problemId, solution_id: id },
          query: { version },
        },
        signal: timeout(),
      },
    );
    if (response.status !== 204) throw new Error("Unexpected delete receipt");
  } catch (failure) {
    if (await reconcile(problemId, id, failure)) throw failure;
  }
}
