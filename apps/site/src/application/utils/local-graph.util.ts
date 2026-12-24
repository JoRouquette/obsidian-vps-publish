import type { ContentBacklinks } from '@core-domain';

export interface LocalGraph {
  /** The centre first, then its neighbours, then theirs. */
  nodes: Array<{ route: string; depth: number }>;
  /** Links between two of those pages, from the linking page to the linked one. */
  edges: Array<{ from: string; to: string }>;
}

/** The pages within `depth` links of a page, in either direction, `maxNodes` at most. */
export function buildLocalGraph(
  backlinks: ContentBacklinks,
  route: string,
  depth: number,
  maxNodes: number
): LocalGraph {
  const links = Object.entries(backlinks.pages).flatMap(([to, entry]) =>
    entry.backlinks.map((from) => ({ from, to }))
  );
  const depths = new Map<string, number>([[route, 0]]);

  for (let level = 1; level <= depth; level++) {
    const found = links
      .flatMap(({ from, to }) => {
        if (depths.get(from) === level - 1) return [to];
        return depths.get(to) === level - 1 ? [from] : [];
      })
      .sort();
    for (const neighbour of found) {
      if (depths.size < maxNodes && !depths.has(neighbour)) depths.set(neighbour, level);
    }
  }

  return {
    nodes: [...depths].map(([node, level]) => ({ route: node, depth: level })),
    edges: links.filter(({ from, to }) => depths.has(from) && depths.has(to)),
  };
}
