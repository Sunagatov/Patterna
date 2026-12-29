import { exceedsTextLimit, solutionContent } from "./solutions";
import type { SolutionDraft } from "./solutions";

const prefix = "patterna.solution-draft.v1.";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export class DraftTooLong extends Error {}
export class DraftStorageUnavailable extends Error {}

export interface RecoveredDraft {
  solutionId: string | null;
  newId: string;
  writerId: string;
  baseVersion: number;
  draft: SolutionDraft;
  savedAt: string;
}

export function readDraft(
  storage: Storage,
  problemId: number,
): RecoveredDraft | null {
  let raw: string | null;
  try {
    raw = storage.getItem(prefix + problemId);
  } catch {
    throw new DraftStorageUnavailable("Device storage is unavailable");
  }
  if (!raw) return null;
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object") throw new Error("Invalid draft");
  const record = value as RecoveredDraft;
  if (
    (record.solutionId !== null &&
      (typeof record.solutionId !== "string" ||
        !uuid.test(record.solutionId))) ||
    typeof record.newId !== "string" ||
    !uuid.test(record.newId) ||
    typeof record.writerId !== "string" ||
    !uuid.test(record.writerId) ||
    !Number.isInteger(record.baseVersion) ||
    record.baseVersion < 0 ||
    (record.solutionId === null && record.baseVersion !== 0) ||
    typeof record.savedAt !== "string" ||
    Number.isNaN(Date.parse(record.savedAt)) ||
    !record.draft ||
    typeof record.draft !== "object" ||
    Object.keys(solutionContent(record.draft)).some(
      (key) => typeof record.draft[key as keyof SolutionDraft] !== "string",
    ) ||
    exceedsTextLimit(record.draft.code) ||
    exceedsTextLimit(record.draft.thoughts)
  )
    throw new Error("Invalid draft");
  return record;
}

export function requireCurrentDraft(
  storage: Storage,
  problemId: number,
  expected: RecoveredDraft,
) {
  const current = readDraft(storage, problemId);
  if (JSON.stringify(current) !== JSON.stringify(expected))
    throw new Error("The device draft changed");
}

export function writeDraft(
  storage: Storage,
  problemId: number,
  draft: RecoveredDraft,
  recovery: RecoveredDraft | null = null,
) {
  // Never replace a recoverable draft with one our own reader would reject.
  if (
    exceedsTextLimit(draft.draft.code) ||
    exceedsTextLimit(draft.draft.thoughts)
  )
    throw new DraftTooLong();
  if (recovery) {
    requireCurrentDraft(storage, problemId, recovery);
  } else {
    const existing = readDraft(storage, problemId);
    if (existing && existing.writerId !== draft.writerId)
      throw new Error("Another tab has a draft");
  }
  storage.setItem(prefix + problemId, JSON.stringify(draft));
}

export function discardDraft(
  storage: Storage,
  problemId: number,
  expected?: string | RecoveredDraft,
) {
  if (typeof expected === "string") {
    if (readDraft(storage, problemId)?.writerId !== expected) return;
  } else if (expected) {
    requireCurrentDraft(storage, problemId, expected);
  } else {
    let existing: RecoveredDraft | null = null;
    try {
      existing = readDraft(storage, problemId);
    } catch (failure) {
      if (failure instanceof DraftStorageUnavailable) throw failure;
      // A damaged recovery has no writer ID. Only discard it while still damaged.
    }
    if (existing) throw new Error("Another tab replaced the damaged draft");
  }
  storage.removeItem(prefix + problemId);
}
