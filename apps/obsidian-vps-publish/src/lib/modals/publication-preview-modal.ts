import type { PublicationPreview } from '@core-application';
import { type App, Modal } from 'obsidian';

import { translate } from '../../i18n';
import type { Translations } from '../../i18n/locales';

/** Shows what a publication would change and asks to go on. Closing means no. */
export function confirmPublicationPreview(
  app: App,
  preview: PublicationPreview,
  translations: Translations
): Promise<boolean> {
  return new Promise((resolve) =>
    new PublicationPreviewModal(app, preview, translations, resolve).open()
  );
}

class PublicationPreviewModal extends Modal {
  private confirmed = false;

  constructor(
    app: App,
    private readonly preview: PublicationPreview,
    private readonly translations: Translations,
    private readonly answer: (confirmed: boolean) => void
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, titleEl, preview, translations } = this;
    const t = translations.publicationPreview;
    titleEl.setText(t.title);
    contentEl.empty();
    contentEl.createEl('p', {
      text: translate(translations, 'publicationPreview.summary', {
        added: String(preview.added.count),
        modified: String(preview.modified.count),
        removed: String(preview.removed.count),
        total: String(preview.previousTotal),
      }),
    });

    this.renderList(t.removed, preview.removed);
    this.renderList(t.added, preview.added);

    if (preview.frontmatterKeys.length === 0) {
      contentEl.createEl('p', { text: t.noProperties });
    } else {
      this.renderList(t.properties, {
        count: preview.frontmatterKeys.length,
        items: preview.frontmatterKeys.map(({ key, notes }) => `${key} (${notes})`),
      });
    }

    const buttons = contentEl.createDiv({ cls: 'modal-button-container' });
    const cancel = buttons.createEl('button', { text: t.cancelButton });
    cancel.addEventListener('click', () => this.close());
    const confirm = buttons.createEl('button', { text: t.confirmButton, cls: 'mod-cta' });
    confirm.addEventListener('click', () => {
      this.confirmed = true;
      this.close();
    });
    cancel.focus();
  }

  onClose(): void {
    this.contentEl.empty();
    this.answer(this.confirmed);
  }

  /** The server caps the listed entries: the heading keeps the complete count. */
  private renderList(heading: string, { count, items }: { count: number; items: string[] }): void {
    if (count === 0) return;
    const details = this.contentEl.createEl('details');
    details.createEl('summary', { text: `${heading} (${count})` });
    const list = details.createEl('ul');
    for (const item of items) {
      list.createEl('li', { text: item });
    }
    if (count > items.length) {
      list.createEl('li', { text: '…' });
    }
  }
}
