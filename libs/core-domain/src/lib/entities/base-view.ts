/** Valeur d'une cellule, telle que lue dans Obsidian, avant tout filtrage. */
export type BaseCell =
  | { kind: 'empty' }
  | { kind: 'error' }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'date'; value: string }
  | { kind: 'text'; value: string }
  /** `exactPath` : la cible est le chemin du fichier, pas un lien à résoudre. */
  | { kind: 'link'; target: string; alias?: string; exactPath?: boolean }
  | { kind: 'list'; items: BaseCell[] };

export interface BaseColumn {
  /** Identifiant Obsidian : `note.x`, `file.name`, `formula.y`. */
  id: string;
  name: string;
}

export interface BaseRow {
  /** Chemin de la note dans le vault. */
  path: string;
  /** Une cellule par colonne, dans le même ordre. */
  cells: BaseCell[];
}

export interface BaseGroup {
  key: BaseCell;
  rowPaths: string[];
}

export interface BaseView {
  name: string;
  columns: BaseColumn[];
  rows: BaseRow[];
  groupProperty?: string;
  groups?: BaseGroup[];
  limit?: number;
}

export interface BaseLinkResolution {
  /** Chemin de la note visée ; absent si le lien ne vise rien. */
  path?: string;
  /** Lien sans dossier qui pourrait viser un homonyme. */
  ambiguous?: boolean;
}

export type BaseLinkResolver = (target: string, sourcePath: string) => BaseLinkResolution;

export interface BasePageSegment {
  text: string;
  /** Chemin d'une note publiée. */
  href?: string;
}

/** Une cellule publiable : des éléments de liste, chacun fait de segments. */
export type BasePageCell = BasePageSegment[][];

export interface BasePageGroup {
  key: BasePageCell;
  rows: BasePageCell[][];
}

export interface BasePageView {
  name: string;
  columns: string[];
  rows: BasePageCell[][];
  groups?: BasePageGroup[];
}
