import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ContentBacklinks } from '@core-domain';

import { CatalogFacade } from '../../../application/facades/catalog-facade';
import { buildLocalGraph } from '../../../application/utils/local-graph.util';
import { BACKLINKS_REPOSITORY } from '../../../domain/ports/tokens';

const MAX_GRAPH_NODES = 40;
const RING_RADIUS = [0, 90, 160];
const MAX_LABEL = 22;

function shorten(title: string): string {
  return title.length > MAX_LABEL ? `${title.slice(0, MAX_LABEL - 1)}…` : title;
}

/** Pages linking to the current one, and a small graph around it. Nothing is loaded until opened. */
@Component({
  standalone: true,
  selector: 'app-backlinks-panel',
  templateUrl: './backlinks-panel.component.html',
  styleUrls: ['./backlinks-panel.component.scss'],
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BacklinksPanelComponent {
  readonly route = input.required<string>();

  private readonly repository = inject(BACKLINKS_REPOSITORY);
  private readonly catalog = inject(CatalogFacade);

  readonly open = signal(false);
  readonly depth = signal(1);
  readonly failed = signal(false);
  /** No file on the server: feature disabled, or nothing published since the update. */
  readonly missing = signal(false);
  readonly data = signal<ContentBacklinks | null>(null);

  private request = 0;

  private readonly titles = computed(
    () => new Map(this.catalog.manifest().pages.map((page) => [page.route, page.title]))
  );

  readonly backlinks = computed(() => {
    const entry = this.data()?.pages[this.route()];
    return {
      pages: (entry?.backlinks ?? []).map((route) => ({ route, title: this.title(route) })),
      truncated: entry?.truncated === true,
    };
  });

  readonly graph = computed(() => {
    const data = this.data();
    if (!data) return null;
    // One node more than shown tells whether anything was left out.
    let graph = buildLocalGraph(data, this.route(), this.depth(), MAX_GRAPH_NODES + 1);
    const truncated = graph.nodes.length > MAX_GRAPH_NODES;
    if (truncated) graph = buildLocalGraph(data, this.route(), this.depth(), MAX_GRAPH_NODES);
    const { nodes, edges } = graph;
    if (nodes.length < 2) return null;

    const placed = new Map(
      nodes.map((node) => {
        const ring = nodes.filter((other) => other.depth === node.depth);
        const angle = (2 * Math.PI * ring.indexOf(node)) / ring.length - Math.PI / 2;
        const radius = RING_RADIUS[node.depth];
        return [
          node.route,
          {
            ...node,
            title: this.title(node.route),
            label: shorten(this.title(node.route)),
            x: Math.round(radius * Math.cos(angle)),
            y: Math.round(radius * Math.sin(angle)),
          },
        ];
      })
    );
    return {
      truncated,
      nodes: [...placed.values()],
      edges: edges.map(({ from, to }) => ({
        key: `${from} ${to}`,
        from: placed.get(from)!,
        to: placed.get(to)!,
      })),
    };
  });

  constructor() {
    // Another page or a new publication: load again if the panel stays open.
    effect(() => {
      this.route();
      this.catalog.manifest();
      if (untracked(this.open)) void this.load();
    });
  }

  toggle(): void {
    this.open.update((open) => !open);
    if (this.open()) void this.load();
  }

  async load(): Promise<void> {
    const request = ++this.request;
    this.failed.set(false);
    this.missing.set(false);
    try {
      const data = await this.repository.load();
      // A slower, older answer must not replace a newer one.
      if (request === this.request) this.data.set(data);
    } catch (error) {
      if (request !== this.request) return;
      const notFound = error instanceof HttpErrorResponse && error.status === 404;
      (notFound ? this.missing : this.failed).set(true);
    }
  }

  private title(route: string): string {
    return this.titles().get(route) ?? route;
  }
}
