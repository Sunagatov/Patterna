import { useState } from "react";
import { api, errorMessage } from "../../../api/client";
import type { components } from "../../../api/schema";
import { Dialog } from "../../../shared/ui/Dialog";

type Backup = components["schemas"]["BackupDocument"];
type Report = components["schemas"]["RestoreReport"];

const sections = [
  ["progress", "Progress"],
  ["practices", "Practice"],
  ["solutions", "Solutions"],
  ["statusChanges", "Status history"],
] as const;

function requireReport(
  data: Report | undefined,
  applied: boolean,
): asserts data is Report {
  if (
    data?.applied !== applied ||
    sections.some(([key]) => {
      const counts = data[key];
      return (
        !counts ||
        ![
          counts.added,
          counts.unchanged,
          counts.conflicts,
          counts.unavailable,
        ].every((n) => Number.isSafeInteger(n) && n >= 0)
      );
    })
  )
    throw new Error("Incomplete restore report");
}

export function DataTools({ onRestored }: { onRestored: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="button" onClick={() => setOpen(true)}>
        Your data
      </button>
      {open ? (
        <DataDialog onClose={() => setOpen(false)} onRestored={onRestored} />
      ) : null}
    </>
  );
}

function DataDialog({
  onClose,
  onRestored,
}: {
  onClose: () => void;
  onRestored: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [backup, setBackup] = useState<Backup | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  async function download() {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.GET("/api/data/export");
      if (!data) throw new Error("Missing export");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data)], { type: "application/json" }),
      );
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `patterna-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  async function preview(file: File | undefined) {
    setBackup(null);
    setReport(null);
    setError("");
    if (!file) return;
    if (file.size > 32 * 1024 * 1024) {
      setError("Choose a backup of 32 MiB or less.");
      return;
    }
    setBusy(true);
    try {
      let candidate: Backup;
      try {
        candidate = JSON.parse(await file.text()) as Backup;
      } catch {
        setError("This file is not valid JSON.");
        return;
      }
      const { data } = await api.POST("/api/data/restore/preview", {
        body: candidate,
      });
      requireReport(data, false);
      setBackup(candidate);
      setReport(data);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  async function restore() {
    if (!backup || busy) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await api.POST("/api/data/restore", { body: backup });
      requireReport(data, true);
      setReport(data);
      setBackup(null);
      try {
        await onRestored();
      } catch {
        setError(
          "Restore completed. Reload the library to see the restored records.",
        );
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Your data"
      subtitle="Download your saved work or restore a Patterna backup."
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="data-tools-content">
        <h3>Export</h3>
        <p>
          Includes saved solutions, thoughts, practice, status dates and review
          flags. Device drafts and sign-in credentials are excluded. Keep this
          personal file somewhere private.
        </p>
        <button
          className="button"
          disabled={busy}
          onClick={() => void download()}
        >
          Export my data
        </button>
        <h3>Restore</h3>
        <p>
          Preview the file first. Restoring adds missing records and keeps
          existing records when they differ. Problems are matched by source
          identity, even when their internal IDs differ.
        </p>
        <label>
          Choose backup{" "}
          <input
            type="file"
            accept="application/json,.json"
            disabled={busy}
            onChange={(event) => void preview(event.target.files?.[0])}
          />
        </label>
        {busy ? <p role="status">Working…</p> : null}
        {error ? (
          <p className="workspace-error" role="alert">
            {error}
          </p>
        ) : null}
        {report ? (
          <section aria-label="Restore preview" aria-live="polite">
            <h3>{report.applied ? "Restore completed" : "Restore preview"}</h3>
            <div className="data-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Records</th>
                    <th>{report.applied ? "Added" : "To add"}</th>
                    <th>Unchanged</th>
                    <th>Conflicts kept</th>
                    <th>Unavailable</th>
                  </tr>
                </thead>
                <tbody>
                  {sections.map(([key, label]) => (
                    <tr key={key}>
                      <th>{label}</th>
                      <td>{report[key].added}</td>
                      <td>{report[key].unchanged}</td>
                      <td>{report[key].conflicts}</td>
                      <td>{report[key].unavailable}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {report.issues?.length ? (
              <details>
                <summary>
                  Review conflicts and unavailable problems (
                  {report.issues.length}
                  {report.issues.length === 100 ? "+" : ""})
                </summary>
                <ul>
                  {report.issues.map((issue, index) => (
                    <li key={index}>
                      {issue.problem} · {issue.kind}: {issue.reason}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            {!report.applied ? (
              <button
                className="button button-primary"
                disabled={busy}
                onClick={() => void restore()}
              >
                Restore missing records
              </button>
            ) : (
              <p>Existing work was preserved.</p>
            )}
          </section>
        ) : null}
      </div>
    </Dialog>
  );
}
