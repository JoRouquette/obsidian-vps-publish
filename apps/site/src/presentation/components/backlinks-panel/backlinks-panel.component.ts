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
  readonly data = signal<ContentBacklinks | null>(null);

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
    const { nodes, edges } = buildLocalGraph(data, this.route(), this.depth(), MAX_GRAPH_NODES);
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
            x: Math.round(radius * Math.cos(angle)),
            y: Math.round(radius * Math.sin(angle)),
          },
        ];
      })
    );
    return {
      nodes: [...placed.values()],
      edges: edges.map(({ from, to }) => ({
        key: `${from} ${to}`,
        from: placed.get(from)!,
        to: placed.get(to)!,
      })),
    };
  });

  constructor() {
    // Another page: load again if the panel stays open, the publication may have changed.
    effect(() => {
      this.route();
      if (untracked(this.open)) void this.load();
    });
  }

  toggle(): void {
    this.open.update((open) => !open);
    if (this.open()) void this.load();
  }

  private async load(): Promise<void> {
    this.failed.set(false);
    try {
      this.data.set(await this.repository.load());
    } catch {
      this.failed.set(true);
    }
  }

  private title(route: string): string {
    return this.titles().get(route) ?? route;
  }
}
