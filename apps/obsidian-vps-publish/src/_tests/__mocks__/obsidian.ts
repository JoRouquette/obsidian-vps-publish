/**
 * Mock for Obsidian API (Jest)
 *
 * This mock provides minimal implementations of Obsidian classes
 * needed for testing without importing the actual obsidian package.
 */

export class Component {
  load() {}
  onload() {}
  unload() {}
  onunload() {}
  register(_cb: () => void) {}
  registerEvent() {}
  registerDomEvent() {}
  registerInterval() {}
  addChild() {}
  removeChild() {}
}

export class MarkdownRenderer {
  static async render(
    _app: unknown,
    markdown: string,
    el: HTMLElement,
    _sourcePath: string,
    _component: Component | null
  ): Promise<void> {
    // Mock implementation: just set innerHTML
    el.innerHTML = markdown;
  }

  static renderMarkdown(
    markdown: string,
    el: HTMLElement,
    sourcePath: string,
    component: Component
  ): Promise<void> {
    return this.render(null, markdown, el, sourcePath, component);
  }
}

export interface App {
  workspace: unknown;
  vault: unknown;
  metadataCache: unknown;
}

/**
 * `Platform.isDesktop` garde le chargement différé des modules Node dans
 * `DataviewExecutor`. On le fixe à `true` : les suites tournent sur le poste de
 * développement et doivent exercer le même chemin qu'en production desktop —
 * le plugin déclare `isDesktopOnly`.
 */
export const Platform = {
  isDesktop: true,
  isDesktopApp: true,
  isMobile: false,
  isMobileApp: false,
};

// Valeurs des Bases : même hiérarchie que l'API, `toString` rend le texte fourni.
export class Value {
  constructor(readonly text: string = '') {}
  toString() {
    return this.text;
  }
}
export class NullValue extends Value {}
export class NotNullValue extends Value {}
export class PrimitiveValue extends NotNullValue {}
export class BooleanValue extends PrimitiveValue {}
export class NumberValue extends PrimitiveValue {}
export class StringValue extends PrimitiveValue {}
export class HTMLValue extends StringValue {}
export class IconValue extends StringValue {}
export class ImageValue extends StringValue {}
export class LinkValue extends StringValue {}
export class TagValue extends StringValue {}
export class UrlValue extends StringValue {}
export class DateValue extends NotNullValue {}
export class RelativeDateValue extends DateValue {}
export class DurationValue extends NotNullValue {}
export class FileValue extends NotNullValue {}
export class ObjectValue extends NotNullValue {}
export class RegExpValue extends NotNullValue {}
export class ListValue extends NotNullValue {
  constructor(private readonly items: Value[]) {
    super();
  }
  length() {
    return this.items.length;
  }
  get(index: number) {
    return this.items[index];
  }
}

export const apiVersion = '1.16.2';
export const requireApiVersion = jest.fn((_version: string): boolean => true);

export class BasesView {}

export const stringifyYaml = (value: unknown): string => JSON.stringify(value);
