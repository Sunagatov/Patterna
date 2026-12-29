import { describe, expect, it } from "vitest";
import { readDraft, writeDraft, discardDraft } from "./drafts";
import { emptySolution } from "./solutions";

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  } as Storage;
}
const draft = {
  solutionId: null,
  newId: "a1b2c3d4-0000-4000-8000-000000000001",
  writerId: "a1b2c3d4-0000-4000-8000-000000000002",
  baseVersion: 0,
  savedAt: "2026-12-07T12:00:00Z",
  draft: {
    ...emptySolution(),
    code: "λ 😀\nreturn 1",
    thoughts: "Keep these thoughts",
  },
};

describe("recoverable device drafts", () => {
  it("recovers valid Unicode at the same character limit as account saves", () => {
    const device = storage();
    const unicode = {
      ...draft,
      draft: {
        ...draft.draft,
        code: "😀".repeat(100001),
        thoughts: "λ".repeat(200000),
      },
    };
    writeDraft(device, 1, unicode);
    expect(readDraft(device, 1)).toEqual(unicode);
    const oversized = {
      ...unicode,
      draft: { ...unicode.draft, code: "😀".repeat(200001) },
    };
    expect(() => writeDraft(device, 1, oversized)).toThrow();
    expect(readDraft(device, 1)).toEqual(unicode);
    writeDraft(device, 1, draft);
    expect(readDraft(device, 1)).toEqual(draft);
    device.setItem("patterna.solution-draft.v1.1", JSON.stringify(oversized));
    expect(() => readDraft(device, 1)).toThrow();
  });
  it("a damaged-draft discard cannot remove another tab's valid replacement", () => {
    const device = storage();
    device.setItem("patterna.solution-draft.v1.1", "damaged");
    expect(() => readDraft(device, 1)).toThrow();
    device.setItem("patterna.solution-draft.v1.1", JSON.stringify(draft));
    expect(() => discardDraft(device, 1)).toThrow();
    expect(readDraft(device, 1)).toEqual(draft);
    device.setItem("patterna.solution-draft.v1.1", "damaged");
    discardDraft(device, 1);
    expect(device.getItem("patterna.solution-draft.v1.1")).toBeNull();
  });
  it("preserves code, thoughts and stable creation identity across reloads", () => {
    const device = storage();
    writeDraft(device, 1, draft);
    expect(readDraft(device, 1)).toEqual(draft);
    expect(readDraft(device, 2)).toBeNull();
  });
  it("protects another tab's newer draft", () => {
    const device = storage();
    writeDraft(device, 1, draft);
    const other = {
      ...draft,
      writerId: "a1b2c3d4-0000-4000-8000-000000000003",
    };
    expect(() => writeDraft(device, 1, other)).toThrow();
    writeDraft(device, 1, other, draft);
    discardDraft(device, 1, draft.writerId);
    expect(readDraft(device, 1)).toEqual(other);
    discardDraft(device, 1, other.writerId);
    expect(readDraft(device, 1)).toBeNull();
  });
  it("rejects a stale takeover even if the writer and timestamp are unchanged", () => {
    const device = storage();
    const latest = { ...draft, draft: { ...draft.draft, code: "newer edit" } };
    writeDraft(device, 1, latest);
    expect(() => writeDraft(device, 1, draft, draft)).toThrow();
    expect(() => discardDraft(device, 1, draft)).toThrow();
    expect(readDraft(device, 1)).toEqual(latest);
  });
  it("leaves damaged data untouched and reports storage failures", () => {
    const device = storage();
    device.setItem("patterna.solution-draft.v1.1", "damaged");
    expect(() => readDraft(device, 1)).toThrow();
    expect(device.getItem("patterna.solution-draft.v1.1")).toBe("damaged");
    const full = {
      ...device,
      setItem: () => {
        throw new Error("full");
      },
    } as Storage;
    expect(() => writeDraft(full, 2, draft)).toThrow();
  });
  it("retains the old saved version for safe conflict checks", () => {
    const device = storage();
    const saved = { ...draft, solutionId: draft.newId, baseVersion: 4 };
    writeDraft(device, 1, saved);
    expect(readDraft(device, 1)?.baseVersion).toBe(4);
  });
  it("distinguishes unavailable storage from a damaged saved draft", () => {
    const blocked = {
      getItem: () => {
        throw new Error("unavailable");
      },
    } as unknown as Storage;
    expect(() => readDraft(blocked, 1)).toThrow(
      "Device storage is unavailable",
    );
  });
});
