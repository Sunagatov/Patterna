import { useEffect, useState } from "react";
import { api, errorMessage } from "../../api/client";
import type { components } from "../../api/schema";
import type { Problem } from "../library/types";

const date = (value: string) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/London",
  }).format(new Date(value));

export function StatusHistory({ problem }: { problem: Problem }) {
  const [entries, setEntries] =
    useState<components["schemas"]["StatusChangeView"][]>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setEntries(undefined);
    setError("");
    api
      .GET("/api/problems/{problem_id}/status-history", {
        params: { path: { problem_id: problem.id } },
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data)) throw new Error("Missing status history");
        setEntries(data);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(errorMessage(failure));
      });
    return () => controller.abort();
  }, [problem.id, problem.statusChangedAt, attempt]);
  return (
    <section className="status-history">
      <h3>Status history</h3>
      <p>
        {problem.firstSolvedAt
          ? `First known solved date: ${date(problem.firstSolvedAt)}`
          : "First solved date is unknown."}
      </p>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <button
            className="button"
            onClick={() => setAttempt((value) => value + 1)}
          >
            Retry status history
          </button>
        </>
      ) : !entries ? (
        <p role="status">Loading status history…</p>
      ) : entries.length ? (
        <ol>
          {entries.map((entry) => (
            <li key={entry.id}>
              {entry.fromStatus} → {entry.toStatus}
              <br />
              <time dateTime={entry.changedAt}>{date(entry.changedAt)}</time>
            </li>
          ))}
        </ol>
      ) : (
        <p>
          Future manual status changes will appear here. Practice dates are
          recorded separately.
        </p>
      )}
    </section>
  );
}
