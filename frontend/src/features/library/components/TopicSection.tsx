import { useId, useState } from "react";
import { Icon } from "../../../shared/ui/Icon";
import type { Problem } from "../types";
import { TaskRow } from "./TaskRow";
import type { TaskActions } from "./TaskRow";

export const problemBatchSize = 250;
const previewSize = 6;

interface TopicTableProps extends TaskActions {
  category: string;
  problems: Problem[];
}

interface TopicProps extends TopicTableProps {
  collectionProblems: Problem[];
  expanded: boolean;
  onToggle: () => void;
}

function ProblemTable({ category, problems, ...actions }: TopicTableProps) {
  return (
    <table className="task-table">
      <caption className="sr-only">{category} problems</caption>
      <thead>
        <tr>
          <th scope="col">Problem</th>
          <th scope="col">Difficulty</th>
          <th scope="col">Status</th>
          <th scope="col">Practice</th>
          <th scope="col">Review</th>
        </tr>
      </thead>
      <tbody>
        {problems.map((problem) => (
          <TaskRow key={problem.id} problem={problem} {...actions} />
        ))}
      </tbody>
    </table>
  );
}

export function TopicTable(props: TopicTableProps) {
  return (
    <section className="topic-table">
      <h2>{props.category}</h2>
      <div className="topic-group">
        <ProblemTable {...props} />
      </div>
    </section>
  );
}

export function TopicSection({
  category,
  problems,
  collectionProblems,
  expanded,
  onToggle,
  ...actions
}: TopicProps) {
  const [limit, setLimit] = useState(previewSize);
  const panelId = useId();
  const solved = collectionProblems.filter(
    (problem) => problem.status === "Solved",
  ).length;
  const visible = problems.slice(0, limit);
  const more = Math.min(problemBatchSize, problems.length - visible.length);

  return (
    <section className={`topic-group${expanded ? " expanded" : ""}`}>
      <h2 className="topic-h2">
        <button
          className="topic-heading"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={panelId}
        >
          <Icon name="chevronRight" className="topic-chevron" />
          <span className="topic-name">{category}</span>
          <span className="topic-size">
            {problems.length !== collectionProblems.length
              ? `${problems.length} of `
              : ""}
            {collectionProblems.length} problems
          </span>
          <span className="topic-stats">
            <span>
              <strong>{solved}</strong> / {collectionProblems.length}
              <span className="solved-word"> solved</span>
            </span>
            <span className="mini-progress" aria-hidden="true">
              <i
                style={{
                  width: `${(solved / collectionProblems.length) * 100}%`,
                }}
              />
            </span>
          </span>
        </button>
      </h2>
      <div id={panelId} hidden={!expanded}>
        {expanded ? (
          <>
            <ProblemTable category={category} problems={visible} {...actions} />
            {more > 0 ? (
              <button
                className="more-problems"
                onClick={() => setLimit(limit + more)}
              >
                Show {more} more {more === 1 ? "problem" : "problems"}
                <Icon name="chevronDown" />
              </button>
            ) : null}
            {visible.length > previewSize ? (
              <button
                className="more-problems"
                onClick={() => setLimit(previewSize)}
              >
                Show fewer problems
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
