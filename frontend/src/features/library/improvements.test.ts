import { describe, expect, it } from "vitest";
import {
  classificationCoverage,
  matchesFilters,
  practiceQueue,
  problemLabels,
  sortProblems,
} from "./library";
import { emptyFilters } from "./types";
import { initialProblems } from "./data/fixtures";

describe("practice selection and metadata coverage", () => {
  const first = {
    ...initialProblems[0],
    id: 1,
    needsReview: true,
    history: [{ id: "a", date: "2026-11-01" }],
  };
  const second = { ...first, id: 2, status: "Unsolved" as const, history: [] };
  const third = {
    ...first,
    id: 3,
    needsReview: false,
    history: [{ id: "c", date: "2026-11-10" }],
  };
  it("orders review candidates by practice and never changes the source records", () => {
    const original = JSON.stringify([first, second, third]);
    expect(
      practiceQueue([first, second, third], "review").map((p) => p.id),
    ).toEqual([2, 1]);
    expect(
      practiceQueue([first, second, third], "unsolved").map((p) => p.id),
    ).toEqual([2]);
    expect(JSON.stringify([first, second, third])).toBe(original);
  });
  it("uses known source topics and exposes missing classification without inventing tags", () => {
    const unknown = {
      ...second,
      category: "Unclassified",
      listCategories: {},
      tags: [],
    };
    const known = { ...first, category: "Trees", listCategories: {}, tags: [] };
    expect(problemLabels(known)).toEqual(["Trees"]);
    expect(classificationCoverage([known, unknown], "all")).toEqual({
      classified: 1,
      unclassified: 1,
      total: 2,
    });
    expect(
      matchesFilters(known, "", { ...emptyFilters(), labels: ["Trees"] }),
    ).toBe(true);
    expect(
      matchesFilters(unknown, "", {
        ...emptyFilters(),
        classification: "unclassified",
      }),
    ).toBe(true);
    expect(
      matchesFilters(known, "", {
        ...emptyFilters(),
        classification: "unclassified",
      }),
    ).toBe(false);
  });
  it("combines classification and label matching with the platform filter", () => {
    const problem = {
      ...first,
      category: "Trees",
      tags: ["DFS"],
      lcSlug: "tree",
      ncSlug: "",
    };
    const filters = {
      ...emptyFilters(),
      labels: ["Trees", "BFS"],
      classification: "classified" as const,
    };
    expect(matchesFilters(problem, "", { ...filters, labelMatch: "all" })).toBe(
      false,
    );
    expect(
      matchesFilters(problem, "", {
        ...filters,
        labelMatch: "any",
        platforms: ["LeetCode"],
      }),
    ).toBe(true);
    expect(
      matchesFilters(problem, "", {
        ...filters,
        labelMatch: "any",
        platforms: ["NeetCode"],
      }),
    ).toBe(false);
  });
  it("sorts first solves by instant across offsets and fractional seconds", () => {
    const records = [
      { ...first, firstSolvedAt: "2026-06-01T10:00:00Z" },
      { ...second, firstSolvedAt: "2026-06-01T10:00:00.500Z" },
      { ...third, firstSolvedAt: "2026-06-01T10:30:00+01:00" },
    ];
    expect(sortProblems(records, "first-solved").map((p) => p.id)).toEqual([
      3, 1, 2,
    ]);
    expect(sortProblems(records, "first-solved-desc").map((p) => p.id)).toEqual(
      [2, 1, 3],
    );
  });
  it("keeps unknown solved dates last in both sort directions", () => {
    const records = [
      { ...first, firstSolvedAt: "2026-11-01T00:00:00Z" },
      { ...second, firstSolvedAt: null },
      { ...third, firstSolvedAt: "2026-11-10T00:00:00Z" },
    ];
    expect(sortProblems(records, "first-solved").map((p) => p.id)).toEqual([
      1, 3, 2,
    ]);
    expect(sortProblems(records, "first-solved-desc").map((p) => p.id)).toEqual(
      [3, 1, 2],
    );
  });
});
