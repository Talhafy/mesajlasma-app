export default function MessageSearchSnippet({ text: primary, query, alternate }: { text: string; query: string; alternate?: string }) {
  const term = query.trim().toLocaleLowerCase('tr-TR');
  const text = alternate?.toLocaleLowerCase('tr-TR').includes(term) && !primary.toLocaleLowerCase('tr-TR').includes(term)
    ? alternate : primary;
  const match = term ? text.toLocaleLowerCase('tr-TR').indexOf(term) : -1;
  if (match < 0) return <>{text.length > 100 ? `${text.slice(0, 100)}…` : text}</>;
  const start = Math.max(0, match - 28);
  const end = Math.min(text.length, match + term.length + 40);
  return <>{start > 0 && '…'}{text.slice(start, match)}<mark>{text.slice(match, match + term.length)}</mark>{text.slice(match + term.length, end)}{end < text.length && '…'}</>;
}
