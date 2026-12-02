import type { PublishableNote } from '@core-domain';

import { MarkdownItRenderer } from '../markdown-it.renderer';

describe('MarkdownItRenderer with Obsidian comments', () => {
  const render = (content: string): Promise<string> =>
    new MarkdownItRenderer().render({
      noteId: 'n1',
      content,
      assets: [],
      resolvedWikilinks: [],
      routing: { fullPath: '/n1', slug: 'n1' },
    } as unknown as PublishableNote);

  it('does not publish the text of a %% comment', async () => {
    const html = await render('visible\n\n%%private remark%%\n\nalso visible');

    expect(html).toContain('visible');
    expect(html).toContain('also visible');
    expect(html).not.toContain('private remark');
    expect(html).not.toContain('%%');
  });

  it('does not render markup hidden in a multi-line comment', async () => {
    const html = await render('start\n%%\n# Secret heading\n> [!note] hidden callout\n%%\nend');

    expect(html).not.toContain('Secret heading');
    expect(html).not.toContain('hidden callout');
    expect(html).toContain('start');
    expect(html).toContain('end');
  });
});
