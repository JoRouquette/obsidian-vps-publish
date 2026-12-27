import type { BaseCell, BaseLinkResolver, BaseView } from '@core-domain/entities/base-view';
import {
  apiVersion,
  type App,
  BasesView,
  Component,
  MarkdownRenderer,
  parseYaml,
  type Plugin,
  type QueryController,
  stringifyYaml,
  TFile,
} from 'obsidian';

import { BaseNotFoundError } from './base-not-found.error';
import { areBasesSupported, MIN_BASES_OBSIDIAN_VERSION } from './bases-support';
import { toBaseCell } from './convert-base-value';
import type { BaseExtractionHost, BaseViewRendering } from './extract-base-view';

export const BASE_EXPORT_VIEW_TYPE = 'vps-publish-export';

const EXPORT_ID_KEY = 'vpsExportId';

/** `grouped` vient de la définition : `config.get` ne rend pas `groupBy`. */
export function readBaseView(view: BasesView, grouped: boolean): BaseView {
  const order = view.config.getOrder();
  const columnIds = order.length ? order : (['file.name'] as typeof order);
  const result: BaseView = {
    name: view.config.name,
    columns: columnIds.map((id) => ({ id, name: view.config.getDisplayName(id) })),
    rows: view.data.data.map((entry) => ({
      path: entry.file.path,
      cells: columnIds.map((id): BaseCell => {
        const cell = toBaseCell(entry.getValue(id));
        // Le nom du fichier mène à sa note : son chemin est connu, sans résolution.
        return id === 'file.name' && cell.kind === 'text'
          ? { kind: 'link', target: entry.file.path, alias: cell.value, exactPath: true }
          : cell;
      }),
    })),
  };
  if (grouped) {
    result.groups = view.data.groupedData.map((group) => ({
      key: group.hasKey() ? toBaseCell(group.key) : { kind: 'empty' as const },
      rowPaths: group.entries.map((entry) => entry.file.path),
    }));
  }
  return result;
}

/** Rend les vues d'export hors écran et reçoit leurs résultats. */
export class ObsidianBaseHost implements BaseExtractionHost {
  private readonly pending = new Map<string, (view: BasesView) => void>();
  private registered = false;
  private nextId = 0;

  constructor(private readonly app: App) {}

  register(plugin: Plugin): void {
    if (!areBasesSupported()) return;
    const { pending } = this;
    class ExportView extends BasesView {
      readonly type = BASE_EXPORT_VIEW_TYPE;

      constructor(
        controller: QueryController,
        private readonly containerEl: HTMLElement
      ) {
        super(controller);
      }

      onDataUpdated(): void {
        const id = this.config.get(EXPORT_ID_KEY);
        const deliver = typeof id === 'string' ? pending.get(id) : undefined;
        if (deliver) deliver(this);
        else this.containerEl.setText(this.config.name);
      }
    }

    this.registered = plugin.registerBasesView(BASE_EXPORT_VIEW_TYPE, {
      name: 'Export VPS',
      icon: 'lucide-upload',
      factory: (controller, containerEl) => new ExportView(controller, containerEl),
    });
  }

  versionStatus(): 'too-old' | 'tested' | 'newer' {
    if (!areBasesSupported()) return 'too-old';
    return apiVersion === MIN_BASES_OBSIDIAN_VERSION ? 'tested' : 'newer';
  }

  async readBaseDocument(basePath: string): Promise<unknown> {
    const file = this.app.vault.getAbstractFileByPath(basePath);
    if (!(file instanceof TFile)) throw new BaseNotFoundError();
    return parseYaml(await this.app.vault.read(file)) as unknown;
  }

  /** Résout les liens d'une publication ; les homonymes sont comptés une fois. */
  createLinkResolver(): BaseLinkResolver {
    // Compté au premier lien : une publication sans base ne parcourt pas le vault.
    let namesakes: Map<string, number> | undefined;
    return (target, sourcePath) => {
      namesakes ??= this.countNamesakes();
      return {
        path: this.app.metadataCache.getFirstLinkpathDest(target, sourcePath)?.path,
        ambiguous: !target.includes('/') && (namesakes.get(target.toLowerCase()) ?? 0) > 1,
      };
    };
  }

  private countNamesakes(): Map<string, number> {
    const namesakes = new Map<string, number>();
    for (const file of this.app.vault.getMarkdownFiles()) {
      const name = file.basename.toLowerCase();
      namesakes.set(name, (namesakes.get(name) ?? 0) + 1);
    }
    return namesakes;
  }

  isViewRegistered(): boolean {
    return this.registered;
  }

  uncachedMarkdownCount(): number {
    return this.app.vault
      .getMarkdownFiles()
      .filter((file) => !this.app.metadataCache.getFileCache(file)).length;
  }

  onVaultChange(listener: () => void): () => void {
    const { vault, metadataCache } = this.app;
    const vaultRefs = [
      vault.on('create', listener),
      vault.on('modify', listener),
      vault.on('delete', listener),
      vault.on('rename', listener),
    ];
    const cacheRefs = [
      metadataCache.on('changed', listener),
      metadataCache.on('deleted', listener),
    ];
    return () => {
      vaultRefs.forEach((ref) => vault.offref(ref));
      cacheRefs.forEach((ref) => metadataCache.offref(ref));
    };
  }

  renderView(definition: Record<string, unknown>, sourcePath: string): BaseViewRendering {
    const id = `${Date.now()}-${this.nextId++}`;
    const views = definition['views'] as Array<Record<string, unknown>>;
    const grouped = views.some((view) => Boolean(view['groupBy']));
    const yaml = stringifyYaml({
      ...definition,
      views: views.map((view) => ({ ...view, [EXPORT_ID_KEY]: id })),
    });
    // Une clôture plus longue que toute suite d'accents graves de la définition.
    const longest = Math.max(2, ...(yaml.match(/`+/g) ?? []).map((run) => run.length));
    const fence = '`'.repeat(longest + 1);

    // Hors écran mais affiché : Obsidian n'évalue pas une vue dont le conteneur est masqué.
    const container = activeDocument.body.createDiv({ cls: 'ptpv-base-export-host' });
    const component = new Component();
    component.load();

    const delivery = new Promise<BaseView>((resolve, reject) => {
      this.pending.set(id, (view) => {
        this.pending.delete(id);
        try {
          resolve(readBaseView(view, grouped));
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
      MarkdownRenderer.render(
        this.app,
        `${fence}base\n${yaml}\n${fence}`,
        container,
        sourcePath,
        component
      ).catch(reject);
    });

    return {
      delivery,
      dispose: () => {
        this.pending.delete(id);
        component.unload();
        container.remove();
      },
    };
  }
}
