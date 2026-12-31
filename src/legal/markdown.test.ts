import { describe, expect, it } from 'vitest';
import { inline, parseMarkdown } from './markdown';
import { PRIVACY } from './privacy';
import { TERMS } from './terms';

describe('parseMarkdown', () => {
  it('reads headings, paragraphs and lists', () => {
    const blocks = parseMarkdown(
      '# Title\n\nOne line\nand more.\n\n## Part\n\n- a\n- b\n  goes on\n\nEnd.',
    );
    expect(blocks).toEqual([
      { kind: 'heading', level: 1, text: 'Title' },
      { kind: 'paragraph', text: 'One line and more.' },
      { kind: 'heading', level: 2, text: 'Part' },
      { kind: 'list', items: ['a', 'b goes on'] },
      { kind: 'paragraph', text: 'End.' },
    ]);
  });

  it('ends a paragraph where a list starts', () => {
    expect(parseMarkdown('Do not:\n- x')).toEqual([
      { kind: 'paragraph', text: 'Do not:' },
      { kind: 'list', items: ['x'] },
    ]);
  });
});

describe('inline', () => {
  it('makes bold text and placeholders, and keeps markup as text', () => {
    const parts = inline('**Orders.** Ask [CONTACT EMAIL] <script>');
    expect(parts).toHaveLength(4);
    expect(parts[3]).toBe(' <script>');
  });
});

describe('the legal texts', () => {
  it.each([
    ['terms', TERMS],
    ['privacy', PRIVACY],
  ])('%s starts with its title and has the owner placeholders', (_name, text) => {
    const blocks = parseMarkdown(text);
    expect(blocks[0]?.kind).toBe('heading');
    expect(text).toContain('[OWNER LEGAL NAME]');
    expect(text).toContain('[CONTACT EMAIL]');
  });

  it("disclaims the data suppliers' liability, as Interline's terms ask", () => {
    expect(TERMS).toMatch(/Our data suppliers have no liability to you/);
    expect(TERMS).toMatch(/Interline Technologies and Transitland/);
  });
});
