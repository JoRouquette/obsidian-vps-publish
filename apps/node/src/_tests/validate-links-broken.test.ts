import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ValidateLinksService } from '../infra/sessions/validate-links.service';

describe('ValidateLinksService broken links', () => {
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'broken-links-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('reports each missing target of a page once', async () => {
    await fs.writeFile(
      path.join(root, 'page.html'),
      '<p><a data-wikilink="Gone" href="/gone">Gone</a> <a data-wikilink="Gone" href="/gone">again</a></p>'
    );
    const links: unknown[] = [];

    await new ValidateLinksService().validateAllLinks(root, { pages: [] }, (link) =>
      links.push(link)
    );

    expect(links).toEqual([{ page: '/page', target: 'Gone' }]);
  });
});
