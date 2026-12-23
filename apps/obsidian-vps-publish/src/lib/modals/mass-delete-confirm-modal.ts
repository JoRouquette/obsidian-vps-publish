import { type App, Modal } from 'obsidian';

import type { Translations } from '../../i18n/locales';

/** Asks before a publication that removes a large share of the site. Closing means no. */
export function confirmMassDelete(
  app: App,
  detail: string,
  translations: Translations
): Promise<boolean> {
  return new Promise((resolve) =>
    new MassDeleteConfirmModal(app, detail, translations, resolve).open()
  );
}

class MassDeleteConfirmModal extends Modal {
  private confirmed = false;

  constructor(
    app: App,
    private readonly detail: string,
    private readonly translations: Translations,
    private readonly answer: (confirmed: boolean) => void
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, titleEl } = this;
    const t = this.translations.massDelete;
    titleEl.setText(t.title);
    contentEl.empty();
    contentEl.createEl('p', { text: t.description });
    contentEl.createEl('p', { text: this.detail });

    const buttons = contentEl.createDiv({ cls: 'modal-button-container' });
    const cancel = buttons.createEl('button', { text: t.cancelButton, cls: 'mod-cta' });
    cancel.addEventListener('click', () => this.close());
    const confirm = buttons.createEl('button', { text: t.confirmButton, cls: 'mod-warning' });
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
}
