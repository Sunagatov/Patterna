import { describe, expect, it } from "vitest";
import {
  emptySolution,
  loadSolutions,
  solutionContent,
  solutionsKey,
  validateSolution,
} from "./solutions";

const firstDate = "2026-11-16T12:00:00.000Z";
const laterDate = "2026-11-16T13:00:00.000Z";
const draft = {
  ...emptySolution(),
  id: "dfs",
  problemId: 1,
  createdAt: firstDate,
  updatedAt: laterDate,
  title: "DFS",
  code: "// DFS\nreturn answer;",
  thoughts: "**Remember** the visited set.",
};

function memoryStorage(raw: string | null = null) {
  return { getItem: (key: string) => (key === solutionsKey ? raw : null) };
}

describe("personal solutions", () => {
  it("allows code-only and thoughts-only entries but rejects empty formatting", () => {
    expect(
      validateSolution({ ...emptySolution(), code: "return 1;" }),
    ).toBeNull();
    expect(
      validateSolution({
        ...emptySolution(),
        thoughts: "## Approach\n- Use two pointers",
      }),
    ).toBeNull();
    expect(
      validateSolution({ ...emptySolution(), thoughts: "** **\n- " }),
    ).toBeTruthy();
    expect(validateSolution(emptySolution())).toBeTruthy();
  });

  it("reports the oversized field and counts Unicode code points like the API", () => {
    const limit = "x".repeat(199_999) + "🧩";
    expect(validateSolution({ ...emptySolution(), code: limit })).toBeNull();
    expect(validateSolution({ ...emptySolution(), code: limit + "x" })).toBe(
      "Solution code must be 200,000 characters or fewer.",
    );
    expect(
      validateSolution({ ...emptySolution(), thoughts: limit + "x" }),
    ).toBe("Solution thoughts must be 200,000 characters or fewer.");
  });

  it("requires content inside numbered items and fences on new saves", () => {
    for (const thoughts of [
      "1. \n2. ",
      "```python\n```",
      "```text\r\n  \r\n```",
    ])
      expect(validateSolution({ ...emptySolution(), thoughts })).toBeTruthy();
    for (const thoughts of ["7. First step", "1.", "```\n---\n```"])
      expect(validateSolution({ ...emptySolution(), thoughts })).toBeNull();
  });

  it("reads older browser saves that contain a Markdown placeholder", () => {
    const legacy = { ...draft, code: "", thoughts: "1. " };
    expect(loadSolutions(memoryStorage(JSON.stringify([legacy])))).toEqual([
      legacy,
    ]);
  });

  it("imports multiple legacy solutions without mixing their metadata or thoughts", () => {
    const entries = [
      draft,
      {
        ...draft,
        id: "bfs",
        title: "BFS",
        language: "Kotlin",
        code: 'val x = "🧩 <script>"',
        thoughts: "Track each level.",
      },
    ];
    const loaded = loadSolutions(memoryStorage(JSON.stringify(entries)));
    expect(loaded).toEqual(entries);
    expect(solutionContent(loaded[0])).not.toHaveProperty("id");
  });

  it("does not silently erase corrupt, duplicate or invalid solution data", () => {
    expect(loadSolutions(memoryStorage())).toEqual([]);
    const entries = [draft];
    for (const raw of [
      "broken json",
      "{}",
      JSON.stringify([...entries, ...entries]),
      JSON.stringify([{ ...entries[0], createdAt: "invalid" }]),
      JSON.stringify([{ ...entries[0], thoughts: 42 }]),
    ]) {
      const storage = memoryStorage(raw);
      expect(() => loadSolutions(storage)).toThrow();
      expect(storage.getItem(solutionsKey)).toBe(raw);
    }
  });

  it("surfaces storage failures instead of importing an empty backup", () => {
    expect(() =>
      loadSolutions({
        getItem: () => {
          throw new Error("blocked");
        },
      }),
    ).toThrow("blocked");
  });
});
