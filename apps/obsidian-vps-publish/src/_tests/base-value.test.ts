import * as obsidian from 'obsidian';

import { toBaseCell } from '../lib/bases/convert-base-value';

const make = (name: string, argument: unknown = ''): unknown =>
  new (obsidian as unknown as Record<string, new (value: unknown) => unknown>)[name](argument);

describe('toBaseCell', () => {
  it.each([
    ['NullValue', '', { kind: 'empty' }],
    ['ObjectValue', 'secret', { kind: 'empty' }],
    ['HTMLValue', '<b>secret</b>', { kind: 'empty' }],
    ['ImageValue', 'private/a.png', { kind: 'empty' }],
    ['IconValue', 'lucide-x', { kind: 'empty' }],
    ['RegExpValue', 'secret', { kind: 'empty' }],
    ['Value', 'Error: secret', { kind: 'error' }],
    ['BooleanValue', 'false', { kind: 'boolean', value: false }],
    ['NumberValue', '12', { kind: 'text', value: '12' }],
    ['TagValue', '#a', { kind: 'text', value: '#a' }],
    ['DateValue', '2026-12-26T10:00:00', { kind: 'date', value: '2026-12-26' }],
    ['LinkValue', '[[a/b|c|d]]', { kind: 'link', target: 'a/b', alias: 'c|d' }],
    ['LinkValue', '[[a/b]]', { kind: 'link', target: 'a/b' }],
    ['FileValue', 'private/a.md', { kind: 'link', target: 'private/a.md', alias: 'a' }],
  ])('%s %s', (name, text, expected) => {
    expect(toBaseCell(make(name, text))).toEqual(expected);
  });

  it('converts lists item by item', () => {
    expect(toBaseCell(make('ListValue', [make('StringValue', 'x')]))).toEqual({
      kind: 'list',
      items: [{ kind: 'text', value: 'x' }],
    });
  });

  it('treats a missing value as empty', () => {
    expect(toBaseCell(null)).toEqual({ kind: 'empty' });
  });
});
