/** Flattens a read document into view rows. Iterative, so depth is unlimited. */

import type { TreeRow } from "../../domain/tree";
import type { JsonNode } from "./reader";

type Pending =
  | { readonly node: JsonNode; readonly key: string; readonly depth: number }
  | { readonly close: number };

type OpenRow = { -readonly [Field in keyof TreeRow]: TreeRow[Field] };

export const buildTreeRows = (root: JsonNode): TreeRow[] => {
  const rows: OpenRow[] = [];
  const pending: Pending[] = [{ node: root, key: "", depth: 0 }];

  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if ("close" in next) {
      const row = rows[next.close];
      if (row) row.end = rows.length;
      continue;
    }

    const { node, key, depth } = next;
    const index = rows.length;

    if (node.kind !== "object" && node.kind !== "array") {
      rows.push({
        depth,
        key,
        value: node.source,
        kind: "value",
        childCount: 0,
        end: index + 1,
      });
      continue;
    }

    const childCount = node.kind === "object" ? node.members.length : node.items.length;
    rows.push({ depth, key, value: "", kind: node.kind, childCount, end: index + 1 });
    pending.push({ close: index });

    // Pushed last to first, so that the first child is read first.
    for (let child = childCount - 1; child >= 0; child -= 1) {
      if (node.kind === "object") {
        const member = node.members[child];
        if (member) {
          pending.push({
            node: member.value,
            key: member.keySource.slice(1, -1),
            depth: depth + 1,
          });
        }
      } else {
        const item = node.items[child];
        if (item) pending.push({ node: item, key: String(child), depth: depth + 1 });
      }
    }
  }

  return rows;
};
