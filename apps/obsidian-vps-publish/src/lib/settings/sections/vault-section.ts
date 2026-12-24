import { Setting } from 'obsidian';

import { translate } from '../../../i18n';
import { FolderSuggest } from '../../suggesters/folder-suggester';
import type { SettingsViewContext } from '../context';

export function renderVaultSection(root: HTMLElement, ctx: SettingsViewContext): void {
  const { t, settings, logger } = ctx;

  const vaultBlock = root.createDiv({ cls: 'ptpv-block' });

  new Setting(vaultBlock).setName(t.settings.vault.title).setHeading();

  vaultBlock.createDiv({
    cls: 'ptpv-help',
    text: t.settings.vault?.help,
  });

  new Setting(vaultBlock)
    .setName(t.settings.vault?.assetsFolderLabel)
    .setDesc(t.settings.vault?.assetsFolderDescription)
    .addText((text) => {
      text
        .setPlaceholder(translate(t, 'placeholders.assetsFolder'))
        .setValue(settings.assetsFolder || 'assets')
        .onChange(async (value) => {
          logger.debug('Assets folder changed', { value });
          settings.assetsFolder = value.trim() || 'assets';
          await ctx.save();
        });

      new FolderSuggest(ctx.app, text.inputEl);
    });

  new Setting(vaultBlock)
    .setName(t.settings.vault?.enableAssetsVaultFallbackLabel)
    .setDesc(t.settings.vault?.enableAssetsVaultFallbackDescription)
    .addToggle((toggle) =>
      toggle.setValue(settings.enableAssetsVaultFallback).onChange(async (value) => {
        logger.debug('enableAssetsVaultFallback changed', { value });
        settings.enableAssetsVaultFallback = value;
        await ctx.save();
      })
    );

  new Setting(vaultBlock)
    .setName(t.settings.vault?.previewBeforePublishingLabel)
    .setDesc(t.settings.vault?.previewBeforePublishingDescription)
    .addToggle((toggle) =>
      toggle.setValue(settings.previewBeforePublishing ?? false).onChange(async (value) => {
        settings.previewBeforePublishing = value;
        await ctx.save();
      })
    );

  new Setting(vaultBlock)
    .setName(t.settings.vault?.publicationReportFolderLabel)
    .setDesc(t.settings.vault?.publicationReportFolderDescription)
    .addText((text) => {
      text.setValue(settings.publicationReportFolder ?? '').onChange(async (value) => {
        settings.publicationReportFolder = value.trim();
        await ctx.save();
      });

      new FolderSuggest(ctx.app, text.inputEl);
    });
}
