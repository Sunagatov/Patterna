import { useCallback, useRef, useState } from "react";
import {
  deleteSolution,
  readSolutions,
  saveSolution,
} from "./solutionRequests";
import { errorMessage } from "../../api/client";
import type { ApiSolution } from "../../api/client";
import type { SolutionDraft } from "./solutions";

export function useSolutions(initial: ApiSolution[]) {
  const [entries, setEntries] = useState(initial);
  const loadedRef = useRef(new Set(initial.map((entry) => entry.problemId)));
  const pending = useRef(new Set<number>());
  const generation = useRef(0);
  const [loaded, setLoaded] = useState(new Set(loadedRef.current));
  const [errors, setErrors] = useState<Record<number, string>>({});
  const load = useCallback(async (problemId: number) => {
    if (loadedRef.current.has(problemId) || pending.current.has(problemId))
      return;
    pending.current.add(problemId);
    const requestGeneration = generation.current;
    setErrors((current) => ({ ...current, [problemId]: "" }));
    try {
      const data = await readSolutions(problemId);
      if (requestGeneration !== generation.current) return;
      setEntries((current) => [
        ...current.filter((entry) => entry.problemId !== problemId),
        ...data,
      ]);
      loadedRef.current.add(problemId);
      setLoaded(new Set(loadedRef.current));
    } catch (failure) {
      if (requestGeneration !== generation.current) return;
      setErrors((current) => ({
        ...current,
        [problemId]: errorMessage(failure),
      }));
    } finally {
      if (requestGeneration === generation.current)
        pending.current.delete(problemId);
    }
  }, []);

  return {
    entries,
    load,
    loaded,
    errors,
    replaceEntries: (next: ApiSolution[]) => {
      generation.current += 1;
      pending.current.clear();
      setErrors({});
      setEntries(next);
      loadedRef.current = new Set(next.map((entry) => entry.problemId));
      setLoaded(new Set(loadedRef.current));
    },
    save: async (
      problemId: number,
      id: string,
      draft: SolutionDraft,
      baseVersion?: number,
    ) => {
      const existing = entries.find((entry) => entry.id === id);
      try {
        const data = await saveSolution(
          problemId,
          id,
          draft,
          baseVersion ?? existing?.version ?? 0,
        );
        setEntries((current) =>
          current.some((entry) => entry.id === id)
            ? current.map((entry) => (entry.id === id ? data : entry))
            : [...current, data],
        );
        return null;
      } catch (error) {
        return errorMessage(error);
      }
    },
    remove: async (id: string) => {
      const entry = entries.find((item) => item.id === id);
      if (!entry) return null;
      try {
        await deleteSolution(entry);
        setEntries((current) => current.filter((item) => item.id !== id));
        return null;
      } catch (error) {
        return errorMessage(error);
      }
    },
  };
}

export type SolutionsController = ReturnType<typeof useSolutions>;
