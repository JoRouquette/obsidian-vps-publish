import type { BaseCell, BaseLinkResolver, BaseView } from '@core-domain/entities/base-view';

export const PRIVATE = 'SECRET';

export const text = (value: string): BaseCell => ({ kind: 'text', value });
export const link = (target: string, alias?: string): BaseCell => ({ kind: 'link', target, alias });
export const list = (...items: BaseCell[]): BaseCell => ({ kind: 'list', items });

/** `Publiee` est publiée ; `SECRET` existe mais ne l'est pas ; `Absente` n'existe pas. */
export const resolveLink: BaseLinkResolver = (target) => {
  const name = target.split('#')[0].split('/').pop() ?? '';
  if (name === 'Publiee') return { path: 'Public/Publiee.md' };
  if (name === 'Homonyme') return { path: 'Public/Homonyme.md', ambiguous: true };
  if (name === PRIVATE) return { path: `Prive/${PRIVATE}.md` };
  return {};
};

export const publishedPaths: ReadonlySet<string> = new Set([
  'Public/Publiee.md',
  'Public/Homonyme.md',
  'Public/A.md',
  'Public/B.md',
  'Public/C.md',
]);

export function view(columnIds: string[], rows: Record<string, BaseCell[]>): BaseView {
  return {
    name: 'Vue',
    columns: columnIds.map((id) => ({ id, name: id })),
    rows: Object.entries(rows).map(([path, cells]) => ({ path, cells })),
  };
}
