import type { KeyboardEvent, ReactNode } from "react";
import type { TreeRow } from "../../domain/tree";
import { rowName } from "./treeRows";

/** Deeper rows are not indented further, so they keep room for their text. */
const MAX_INDENT_LEVEL = 12;
/** Longer scalar values are cut until the user asks for all of them. */
const VALUE_PREVIEW_LENGTH = 500;

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;

export function RowCapNotice({
  shownCount,
  totalCount,
}: {
  readonly shownCount: number;
  readonly totalCount: number;
}): ReactNode {
  if (shownCount >= totalCount) return null;
  return (
    <p className="border-b border-line bg-white/70 px-3 py-2 font-sans text-xs font-semibold text-muted">
      {`Showing the first ${shownCount.toLocaleString("en-US")} of ${totalCount.toLocaleString("en-US")} rows. Use Code view or Download to see all.`}
    </p>
  );
}

/** Indentation before the toggle; the caller sets the step with `--indent`. */
export function RowIndent({
  depth,
  className,
  children,
}: {
  readonly depth: number;
  readonly className: string;
  readonly children: ReactNode;
}): ReactNode {
  const level = Math.min(depth, MAX_INDENT_LEVEL);
  return (
    <span
      data-indent={level}
      style={{ paddingLeft: `calc(var(--indent) * ${String(level)})` }}
      className={`flex shrink-0 select-none items-start ${className}`}
    >
      {depth > MAX_INDENT_LEVEL && (
        <span className="flex h-10 items-center pr-1 font-code text-xs text-muted lg:h-8">
          <span className="sr-only">Level </span>
          {depth}
        </span>
      )}
      {children}
    </span>
  );
}

export function RowToggle({
  row,
  isCollapsed,
  symbol,
  className,
  onToggle,
}: {
  readonly row: TreeRow;
  readonly isCollapsed: boolean;
  readonly symbol: string;
  readonly className: string;
  readonly onToggle: () => void;
}): ReactNode {
  if (row.kind === "value") return <span className="inline-block w-10 lg:w-6" />;

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onToggle();
  };

  return (
    <button
      type="button"
      onClick={onToggle}
      onKeyDown={handleKeyDown}
      className={`h-10 w-10 rounded-sm text-xs focus-visible:outline-2 focus-visible:outline-red-accent lg:h-8 lg:w-6 ${className}`}
      aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${rowName(row)}`}
      aria-expanded={!isCollapsed}
    >
      {symbol}
    </button>
  );
}

/** The source text of a scalar, cut when it is very long. */
export function RowValue({
  row,
  isExpanded,
  onToggle,
}: {
  readonly row: TreeRow;
  readonly isExpanded: boolean;
  readonly onToggle: () => void;
}): ReactNode {
  const { value } = row;
  const isString = value.startsWith('"');
  const length = isString ? value.length - 2 : value.length;
  if (length <= VALUE_PREVIEW_LENGTH) return value;

  const end = VALUE_PREVIEW_LENGTH + (isString ? 1 : 0);
  const cut = isHighSurrogate(value.charCodeAt(end - 1)) ? end - 1 : end;
  const label = isExpanded ? "Show less" : "Show all";

  return (
    <>
      {isExpanded ? value : value.slice(0, cut)}
      {!isExpanded && (
        <span className="text-muted">{`… (${length.toLocaleString("en-US")} characters)`}</span>
      )}
      <button
        type="button"
        onClick={onToggle}
        className="ml-2 min-h-10 rounded-sm px-1 font-sans text-xs font-semibold underline hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-red-accent lg:min-h-6"
        aria-label={`${label} ${rowName(row)}`}
        aria-expanded={isExpanded}
      >
        {label}
      </button>
    </>
  );
}
