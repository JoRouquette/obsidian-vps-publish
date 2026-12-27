import type { BaseCell } from '@core-domain/entities/base-view';
import {
  BooleanValue,
  DateValue,
  DurationValue,
  FileValue,
  HTMLValue,
  IconValue,
  ImageValue,
  LinkValue,
  ListValue,
  NotNullValue,
  NullValue,
  NumberValue,
  StringValue,
  Value,
} from 'obsidian';

const WIKILINK = /^\[\[([\s\S]*)\]\]$/;

/**
 * Valeur d'Obsidian vers cellule. Seules les classes connues sont lues : toute autre
 * donne une cellule vide, pour ne rien écrire dont la forme est inconnue.
 */
export function toBaseCell(value: unknown): BaseCell {
  if (!(value instanceof Value) || value instanceof NullValue) return { kind: 'empty' };
  // Une formule en erreur rend une valeur de la seule classe de base.
  if (!(value instanceof NotNullValue)) return { kind: 'error' };

  if (value instanceof ListValue) {
    return {
      kind: 'list',
      items: Array.from({ length: value.length() }, (_, index) => toBaseCell(value.get(index))),
    };
  }
  // Ces classes héritent de `StringValue` : les écarter avant elle.
  if (value instanceof HTMLValue || value instanceof ImageValue || value instanceof IconValue) {
    return { kind: 'empty' };
  }
  if (value instanceof BooleanValue) {
    return { kind: 'boolean', value: value.toString() === 'true' };
  }
  if (value instanceof DateValue) {
    const text = value.toString();
    return { kind: 'date', value: /^\d{4}-\d{2}-\d{2}/.exec(text)?.[0] ?? text };
  }
  if (value instanceof FileValue) {
    const target = value.toString();
    const fileName = target.split('/').pop() ?? '';
    return { kind: 'link', target, alias: fileName.replace(/\.md$/i, '') };
  }
  if (value instanceof LinkValue) {
    const inner = WIKILINK.exec(value.toString())?.[1];
    if (inner === undefined) return { kind: 'text', value: value.toString() };
    const [target, ...alias] = inner.split('|');
    return alias.length
      ? { kind: 'link', target, alias: alias.join('|') }
      : { kind: 'link', target };
  }
  if (
    value instanceof StringValue ||
    value instanceof NumberValue ||
    value instanceof DurationValue
  ) {
    return { kind: 'text', value: value.toString() };
  }
  return { kind: 'empty' };
}
