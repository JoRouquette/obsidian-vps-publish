import type { VpsConfig } from '@core-domain/entities/vps-config';
import { Setting, TFile } from 'obsidian';

import { baseEntryStatus, isPublishableBasePath } from '../../bases/base-list';
import { areBasesShown } from '../../bases/bases-support';
import { FileSuggest } from '../../suggesters/file-suggester';
import type { SettingsViewContext } from '../context';
import { setFieldError } from '../field-error.util';

/** Liste des `.base` publiés sur un serveur. */
export function renderVpsBases(root: HTMLElement, vps: VpsConfig, ctx: SettingsViewContext): void {
  if (!areBasesShown(ctx.settings)) return;
  draw(root.createDiv({ cls: 'ptpv-bases' }), vps, ctx);
}

// `ctx.refresh` ne redessine pas une sous-page ouverte : la liste se redessine elle-même.
function draw(container: HTMLElement, vps: VpsConfig, ctx: SettingsViewContext): void {
  const { t } = ctx;
  container.empty();

  new Setting(container)
    .setName(t.settings.bases.title)
    .setDesc(t.settings.bases.description)
    .setHeading();

  const bases = vps.bases ?? [];
  const fileExists = (path: string): boolean =>
    ctx.app.vault.getAbstractFileByPath(path) instanceof TFile;

  bases.forEach((basePath, index) => {
    const setting = new Setting(container);
    const label = t.settings.bases.entry.replace('{number}', String(index + 1));
    setting.addSearch((search) => {
      search.inputEl.setAttribute('aria-label', label);
      search.setPlaceholder(label);
      new FileSuggest(ctx.app, search.inputEl, (file) =>
        isPublishableBasePath(file.path, vps.routeTree)
      );
      search.setValue(basePath).onChange((value) => {
        bases[index] = value.trim();
        const status = baseEntryStatus(bases, index, vps.routeTree, fileExists);
        setFieldError(
          setting,
          search.inputEl,
          status === 'ok' || status === 'empty' ? null : t.settings.bases[status]
        );
        void ctx.save();
      });
      const status = baseEntryStatus(bases, index, vps.routeTree, fileExists);
      if (status !== 'ok' && status !== 'empty') {
        setFieldError(setting, search.inputEl, t.settings.bases[status]);
      }
    });
    setting.addButton((button) => {
      button
        .setIcon('trash')
        .setTooltip(`${t.settings.bases.remove} : ${basePath || label}`)
        .onClick(async () => {
          bases.splice(index, 1);
          await ctx.save();
          draw(container, vps, ctx);
        });
    });
  });

  new Setting(container).addButton((button) => {
    button.setButtonText(t.settings.bases.add).onClick(async () => {
      vps.bases = [...bases, ''];
      await ctx.save();
      draw(container, vps, ctx);
    });
  });
}
