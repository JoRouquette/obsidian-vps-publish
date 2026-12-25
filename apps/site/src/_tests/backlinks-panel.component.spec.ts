import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { CatalogFacade } from '../application/facades/catalog-facade';
import { buildLocalGraph } from '../application/utils/local-graph.util';
import { BACKLINKS_REPOSITORY } from '../domain/ports/tokens';
import { BacklinksPanelComponent } from '../presentation/components/backlinks-panel/backlinks-panel.component';

const data = {
  pages: {
    '/a': { backlinks: ['/b'] },
    '/b': { backlinks: ['/c'] },
    '/c': { backlinks: ['/d'], truncated: true },
  },
};

describe('buildLocalGraph', () => {
  it('stops at the requested depth, links followed both ways', () => {
    expect(buildLocalGraph(data, '/b', 1, 10).nodes.map((n) => n.route)).toEqual([
      '/b',
      '/a',
      '/c',
    ]);
    expect(buildLocalGraph(data, '/b', 2, 10).nodes.map((n) => n.route)).toContain('/d');
  });

  it('keeps only the links between the pages shown', () => {
    expect(buildLocalGraph(data, '/a', 1, 10).edges).toEqual([{ from: '/b', to: '/a' }]);
  });

  it('caps the number of pages', () => {
    expect(buildLocalGraph(data, '/b', 2, 2).nodes).toHaveLength(2);
  });
});

describe('BacklinksPanelComponent', () => {
  const load = jest.fn();

  const render = async () => {
    await TestBed.configureTestingModule({
      imports: [BacklinksPanelComponent],
      providers: [
        provideRouter([]),
        { provide: BACKLINKS_REPOSITORY, useValue: { load } },
        {
          provide: CatalogFacade,
          useValue: { manifest: () => ({ pages: [{ route: '/b', title: 'Page B' }] }) },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(BacklinksPanelComponent);
    fixture.componentRef.setInput('route', '/a');
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const openPanel = async () => {
      element.querySelector<HTMLButtonElement>('.toggle')!.click();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { element, openPanel };
  };

  beforeEach(() => load.mockReset().mockResolvedValue(data));

  it('loads nothing until opened, then lists the linking pages by title', async () => {
    const { element, openPanel } = await render();
    expect(load).not.toHaveBeenCalled();

    await openPanel();

    expect(element.querySelector('li a')?.textContent?.trim()).toBe('Page B');
    expect(element.querySelector('svg')).not.toBeNull();
  });

  it('says so when the file cannot be loaded', async () => {
    load.mockRejectedValue(new HttpErrorResponse({ status: 500 }));
    const { element, openPanel } = await render();

    await openPanel();

    expect(element.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('does not report a failure when no backlinks file is published', async () => {
    load.mockRejectedValue(new HttpErrorResponse({ status: 404 }));
    const { element, openPanel } = await render();

    await openPanel();

    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(element.textContent).toContain('publié pour ce site');
  });
});
