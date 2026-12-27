import type {
  BaseCell,
  BaseLinkResolver,
  BasePageCell,
  BasePageGroup,
  BasePageSegment,
  BasePageView,
  BaseView,
} from '@core-domain/entities/base-view';
import type { SanitizationRules } from '@core-domain/entities/sanitization-rules';

export interface SanitizeBaseViewOptions {
  publishedPaths: ReadonlySet<string>;
  resolveLink: BaseLinkResolver;
  excludedTags: readonly string[];
  cleanupRules: readonly SanitizationRules[];
}

export interface SanitizedBaseView {
  view: BasePageView;
  /** Une formule a échoué : la cellule est vide et la base doit être signalée. */
  hasErrorValue: boolean;
}

const COMMENT = /%%[\s\S]*?(?:%%|$)|<!--[\s\S]*?(?:-->|$)/g;
// Une adresse : entre chevrons, ou sans espace avec au plus un niveau de parenthèses.
const ADDRESS = String.raw`(?:<[^<>\n]*>|(?:[^()\s<>]|\([^()\s<>]*\))*)`;
const EMBED = new RegExp(String.raw`!\[\[[^\]]*\]\]|!\[[^\]]*\]\(${ADDRESS}\)`, 'g');
/** Lien HTML vers autre chose que le web : son libellé pourrait nommer une note privée. */
const LOCAL_ANCHOR = /<a\s(?:[^>]*\s)?href\s*=(?!\s*["']?(?:https?|mailto):)/i;
const HTML_TAG = /<\/?[a-zA-Z][^>]*>/g;
// Seules les formes simples sont reconnues. Le reste laisse un `[[` ou un `](` et vide la valeur.
const LINK = new RegExp(String.raw`\[\[([^\]]*)\]\]|\[([^\]]*)\]\((${ADDRESS})\)`, 'g');
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const PUBLIC_URL = /^(?:https?|mailto):/i;
/** Lien mal lu ou adresse locale : au moindre doute, la valeur n'est pas publiée. */
const DOUBT =
  /\[\[|\]\(|\b(?:obsidian|app|vscode(?:-insiders)?):\/\/|\bfile:\/|(?<![\p{L}\p{N}])[a-z]:[\\/]|\\\\[\p{L}\p{N}]|\/mnt\/[a-z]\//iu;
/** Dossier personnel. La casse compte : `/users/42` est une route web, pas un chemin local. */
const HOME_PATH = /(?<![\p{L}\p{N}/.])(?:~|\/(?:home|Users))\//u;
const isDoubtful = (value: string): boolean => DOUBT.test(value) || HOME_PATH.test(value);
const TAG_COLUMNS = new Set(['file.tags', 'note.tags']);

/** Transforme les valeurs d'une vue déjà filtrée en segments publiables. */
export function sanitizeBaseView(
  view: BaseView,
  options: SanitizeBaseViewOptions
): SanitizedBaseView {
  const excludedTags = options.excludedTags
    .map((tag) => tag.replace(/^#/, '').toLowerCase())
    .filter(Boolean);
  const rules = compileRules(options.cleanupRules);
  let hasErrorValue = false;

  const isExcludedTag = (value: string): boolean => {
    const tag = value.trim().replace(/^#/, '').toLowerCase();
    return excludedTags.some((excluded) => tag === excluded || tag.startsWith(`${excluded}/`));
  };

  const cleanText = (value: string): string => {
    let cleaned = value.replace(COMMENT, '');
    for (const rule of rules) cleaned = cleaned.replace(rule.regex, rule.replacement);
    // `](<chemin>)` est une adresse de lien, pas une balise.
    cleaned = cleaned
      .replace(EMBED, '')
      .replace(HTML_TAG, (tag, offset: number, text: string) =>
        text.slice(0, offset).endsWith('](') ? tag : ''
      );
    for (const tag of excludedTags) {
      const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Collé à une ponctuation compris ; `page#ancre` et `/#ancre` ne sont pas des tags.
      cleaned = cleaned.replace(
        new RegExp(
          `(?<![\\p{L}\\p{N}/#-])#${escaped}(?:/[\\p{L}\\p{N}_/-]*)?(?![\\p{L}\\p{N}_-])`,
          'giu'
        ),
        ''
      );
    }
    return cleaned;
  };

  /** `alias` est déjà nettoyé. */
  const linkSegments = (
    rawTarget: string,
    alias: string | undefined,
    sourcePath: string,
    exactPath = false
  ): BasePageSegment[] => {
    const target = exactPath ? rawTarget : rawTarget.split('#')[0].replace(/\.md$/i, '');
    const resolution = exactPath ? { path: target } : options.resolveLink(target, sourcePath);
    if (!resolution.path || !options.publishedPaths.has(resolution.path)) return [];
    // Jamais le dossier écrit dans le lien : ce serait un chemin du vault.
    // Le nom d'un fichier vidé par le nettoyage ne revient pas par son chemin.
    const fallback = exactPath ? '' : (target.split('/').pop() ?? '').replace(/\.md$/i, '');
    const label = alias?.trim() ? alias : fallback;
    if (!label) return [];
    // Le serveur coupe une adresse à `#` ou `?` : le lien mènerait à une autre page.
    const linkable = !resolution.ambiguous && !(exactPath && /[#?]/.test(target));
    return [linkable ? { text: label, href: resolution.path } : { text: label }];
  };

  const textSegments = (value: string, sourcePath: string): BasePageSegment[] => {
    if (LOCAL_ANCHOR.test(value)) return [];
    const cleaned = cleanText(value);
    const segments: BasePageSegment[] = [];
    const pushText = (text: string): void => {
      if (!text) return;
      const last = segments[segments.length - 1];
      if (last && !last.href) last.text += text;
      else segments.push({ text });
    };

    let end = 0;
    for (const match of cleaned.matchAll(LINK)) {
      pushText(cleaned.slice(end, match.index));
      end = (match.index ?? 0) + match[0].length;
      const [, wikilink, markdownLabel, markdownUrl] = match;
      if (wikilink !== undefined) {
        const [target, ...alias] = wikilink.split(/\\?\|/);
        segments.push(...linkSegments(target, alias.join('|'), sourcePath));
        continue;
      }
      const url = markdownUrl.replace(/^<|>$/g, '');
      if (PUBLIC_URL.test(url)) pushText(markdownLabel);
      // Toute autre adresse à schéma (`obsidian:`, `file:`, lecteur) part avec son libellé.
      else if (url && !URL_SCHEME.test(url)) {
        segments.push(...linkSegments(safeDecode(url), markdownLabel, sourcePath));
      }
    }
    pushText(cleaned.slice(end));

    if (segments.some((segment) => isDoubtful(segment.text))) return [];
    return segments.some((segment) => segment.href || segment.text.trim()) ? segments : [];
  };

  const plainText = (value: string): string =>
    textSegments(value, '')
      .map((segment) => segment.text)
      .join('');

  const toPageCell = (cell: BaseCell, sourcePath: string, isTagList: boolean): BasePageCell => {
    let segments: BasePageSegment[];
    switch (cell.kind) {
      case 'empty':
        return [];
      case 'error':
        hasErrorValue = true;
        return [];
      case 'list':
        return cell.items.flatMap((item) => toPageCell(item, sourcePath, isTagList));
      case 'boolean':
        segments = [{ text: cell.value ? '✓' : '✗' }];
        break;
      case 'link': {
        const alias = cell.alias === undefined ? undefined : cleanText(cell.alias);
        segments = linkSegments(
          cell.target,
          alias && isDoubtful(alias) ? '' : alias,
          sourcePath,
          cell.exactPath
        );
        break;
      }
      case 'date':
        segments = textSegments(cell.value, sourcePath);
        break;
      case 'text': {
        // Des tags peuvent être écrits en une seule chaîne : « a, b ».
        const tags = isTagList ? cell.value.split(/[,\s]+/).filter(Boolean) : [];
        if (tags.length > 1) {
          return tags.flatMap((value) => toPageCell({ kind: 'text', value }, sourcePath, true));
        }
        if (isTagList && isExcludedTag(cell.value)) return [];
        segments = textSegments(cell.value, sourcePath);
        break;
      }
    }
    return segments.length ? [segments] : [];
  };

  const isTagColumn = (id: string): boolean => TAG_COLUMNS.has(id.toLowerCase());

  const pageRows = new Map(
    view.rows.map((row) => [
      row.path,
      row.cells.map((cell, index) =>
        toPageCell(cell, row.path, isTagColumn(view.columns[index].id))
      ),
    ])
  );

  const page: BasePageView = {
    name: plainText(view.name),
    columns: view.columns.map((column) => plainText(column.name)),
    rows: [...pageRows.values()],
  };

  if (view.groups) {
    // Deux clés masquées donnent la même clé publiable : les fusionner, sinon
    // les groupes distincts trahiraient des cibles privées différentes.
    const groups = new Map<string, { key: BasePageCell; paths: Set<string> }>();
    const isTagKey = isTagColumn(view.groupProperty ?? '');
    for (const group of view.groups) {
      const key = toPageCell(group.key, group.rowPaths[0] ?? '', isTagKey);
      const id = JSON.stringify(key);
      const merged = groups.get(id) ?? { key, paths: new Set<string>() };
      group.rowPaths.forEach((path) => merged.paths.add(path));
      groups.set(id, merged);
    }
    // Les lignes d'un groupe suivent l'ordre de la vue : un groupe fusionné ne montre pas
    // les groupes privés dont il vient.
    page.groups = [...groups.values()].map(
      ({ key, paths }): BasePageGroup => ({
        key,
        rows: [...pageRows].filter(([path]) => paths.has(path)).map(([, row]) => row),
      })
    );
  }

  return { view: page, hasErrorValue };
}

function compileRules(
  rules: readonly SanitizationRules[]
): Array<{ regex: RegExp; replacement: string }> {
  return rules.flatMap((rule) => {
    if (rule.isEnabled === false || !rule.regex?.trim()) return [];
    try {
      return [{ regex: new RegExp(rule.regex, 'gm'), replacement: rule.replacement ?? '' }];
    } catch {
      return [];
    }
  });
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
