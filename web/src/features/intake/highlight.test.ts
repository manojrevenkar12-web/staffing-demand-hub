import { describe, expect, it } from 'vitest';
import { highlight } from './highlight';

describe('evidence highlighting', () => {
  it('marks each snippet once, in text order, case-insensitively', () => {
    const s = highlight('Bitte 12 Kommissionierer am 05.12. in Halle 3', {
      role: 'kommissionierer',
      date: '05.12.',
      site: 'Halle 3',
      time: '',
    });
    expect(s.filter((x) => x.field).map((x) => [x.field, x.text])).toEqual([
      ['role', 'Kommissionierer'],
      ['date', '05.12.'],
      ['site', 'Halle 3'],
    ]);
    expect(s.map((x) => x.text).join('')).toBe('Bitte 12 Kommissionierer am 05.12. in Halle 3');
  });
  it('ignores snippets that are absent or overlap an earlier one', () => {
    expect(highlight('abc', { a: 'zz', b: 'ab', c: 'bc' })).toEqual([{ text: 'ab', field: 'b' }, { text: 'c' }]);
  });
});
