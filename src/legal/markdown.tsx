// A small Markdown renderer for our own legal texts (src/legal/*.ts): headings (#, ##, ###),
// paragraphs, "- " lists and **bold**. Text in [square brackets] is a placeholder the owner must
// fill, shown highlighted. It builds React elements, never HTML strings, so no text can inject
// markup. Not for user input or other people's Markdown.

import type { ReactNode } from 'react';

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: string[] };

/** A React key for each entry: its text, with a count for repeats. */
function keys(texts: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return texts.map((text) => {
    const n = (seen.get(text) ?? 0) + 1;
    seen.set(text, n);
    return n === 1 ? text : `${text}#${n}`;
  });
}

/** The blocks of a Markdown text (blank lines separate paragraphs). */
export function parseMarkdown(text: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: string[] | null = null;
  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
    if (list) blocks.push({ kind: 'list', items: list });
    list = null;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const heading = /^(#{1,3}) (.+)$/u.exec(line);
    if (heading) {
      flush();
      const hashes = heading[1]?.length ?? 1;
      const level = hashes === 3 ? 3 : hashes === 2 ? 2 : 1;
      blocks.push({ kind: 'heading', level, text: heading[2] ?? '' });
    } else if (line.startsWith('- ')) {
      if (paragraph.length > 0) {
        blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
        paragraph = [];
      }
      (list ??= []).push(line.slice(2));
    } else if (line === '') {
      flush();
    } else if (list) {
      // A line under a list item continues it.
      list[list.length - 1] = `${list.at(-1) ?? ''} ${line}`;
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

/** **bold** and [placeholder] inside one line of text. */
export function inline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\])/u).filter((part) => part !== '');
  const partKeys = keys(parts);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={partKeys[i]}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('[') && part.endsWith(']')) {
      return (
        <mark key={partKeys[i]} data-placeholder="">
          {part}
        </mark>
      );
    }
    return part;
  });
}

/** The Markdown text as React elements. */
export function Markdown({ text }: { text: string }) {
  const blocks = parseMarkdown(text);
  const blockKeys = keys(blocks.map((b) => (b.kind === 'list' ? b.items.join('\n') : b.text)));
  return (
    <>
      {blocks.map((block, i) => {
        const key = blockKeys[i];
        if (block.kind === 'heading') {
          const Tag = (['h1', 'h2', 'h3'] as const)[block.level - 1] ?? 'h2';
          return <Tag key={key}>{inline(block.text)}</Tag>;
        }
        if (block.kind === 'list') {
          const itemKeys = keys(block.items);
          return (
            <ul key={key}>
              {block.items.map((item, j) => (
                <li key={itemKeys[j]}>{inline(item)}</li>
              ))}
            </ul>
          );
        }
        return <p key={key}>{inline(block.text)}</p>;
      })}
    </>
  );
}
