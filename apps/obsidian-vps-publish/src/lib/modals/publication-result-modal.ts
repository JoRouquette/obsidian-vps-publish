import { type App, Modal, setIcon } from 'obsidian';

import type { Translations } from '../../i18n/locales';
import type { PublicationProblem, PublicationReport } from '../utils/publication-report';

export type PublicationOutcome =
  | { status: 'failed'; error: string }
  | (PublicationReport & { duration: string; diagnostics?: string; hint?: string });

export class PublicationResultModal extends Modal {
  private readonly t: Translations['publishResult'];
  private readonly warningsTitle: string;

  constructor(
    app: App,
    private readonly outcome: PublicationOutcome,
    translations: Translations
  ) {
    super(app);
    this.t = translations.publishResult;
    this.warningsTitle = translations.publicationReportNote.baseWarnings;
  }

  onOpen(): void {
    const { contentEl, titleEl, outcome, t } = this;
    contentEl.empty();
    contentEl.addClass('ptpv-result-modal');

    // The icon and the words carry the status: the color is never the only signal.
    titleEl.empty();
    const icon = titleEl.createSpan({ cls: 'ptpv-result-modal__icon' });
    setIcon(
      icon,
      outcome.status === 'success'
        ? 'check-circle'
        : outcome.status === 'issues'
          ? 'alert-triangle'
          : 'x-circle'
    );

    if (outcome.status === 'failed') {
      titleEl.appendText(t.failed);
      contentEl.createEl('p', { text: outcome.error });
      contentEl.createEl('p', { text: t.failedHint });
    } else {
      titleEl.appendText(
        outcome.status === 'success'
          ? t.published
          : t.publishedWithIssues.replace('{count}', String(outcome.problems.length))
      );
      this.renderDetails(outcome);
    }

    const buttons = contentEl.createDiv({ cls: 'modal-button-container' });
    const close = buttons.createEl('button', { text: t.close, cls: 'mod-cta' });
    close.addEventListener('click', () => this.close());
    // Without this, a long report opens scrolled down to the button.
    close.focus({ preventScroll: true });
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private renderDetails(outcome: Exclude<PublicationOutcome, { status: 'failed' }>): void {
    const { contentEl, t } = this;

    if (outcome.problems.length > 0) {
      const list = contentEl.createEl('ul');
      for (const problem of outcome.problems) {
        const item = list.createEl('li');
        item.createEl('strong', { text: problem.fileName });
        item.createDiv({ text: this.describe(problem) });
      }
    }

    if (outcome.warnings?.length) {
      contentEl.createEl('p', { text: this.warningsTitle });
      const list = contentEl.createEl('ul');
      for (const warning of outcome.warnings) {
        const item = list.createEl('li');
        item.createEl('strong', { text: warning.fileName });
        item.createDiv({ text: warning.detail });
      }
    }

    const counts = contentEl.createEl('ul');
    counts.createEl('li', { text: `${t.notesSent}: ${outcome.counts.notesSent}` });
    counts.createEl('li', { text: `${t.notesDeleted}: ${outcome.counts.notesDeleted}` });
    counts.createEl('li', { text: `${t.attachments}: ${outcome.counts.attachments}` });
    contentEl.createEl('p', { text: outcome.duration });

    if (outcome.diagnostics) {
      const details = contentEl.createEl('details');
      details.createEl('summary', { text: t.diagnostics });
      details.createEl('pre', { text: outcome.diagnostics.trim() });
    }
    if (outcome.hint) {
      contentEl.createEl('p', { text: outcome.hint.trim() });
    }
  }

  private describe(problem: PublicationProblem): string {
    switch (problem.kind) {
      case 'extension-mismatch':
        return this.t.extensionMismatch.replace(/\{extension\}/g, problem.expectedExtension);
      case 'missing':
        return this.t.missing.replace('{note}', () => problem.notePath);
      case 'base':
        return this.t.base.replace('{reason}', () => problem.detail);
      case 'rejected':
        return this.t.rejected.replace('{detail}', () => problem.detail);
    }
  }
}
