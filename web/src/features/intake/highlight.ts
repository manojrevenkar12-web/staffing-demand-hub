export interface Segment {
  text: string;
  field?: string;
}

/** Splits an email into plain text and the snippets the extractor read each field from. */
export function highlight(text: string, evidence: Record<string, string>): Segment[] {
  const hits: Array<{ at: number; len: number; field: string }> = [];
  for (const [field, snippet] of Object.entries(evidence)) {
    if (!snippet) continue;
    const at = text.toLowerCase().indexOf(snippet.toLowerCase());
    if (at >= 0 && !hits.some((h) => at < h.at + h.len && h.at < at + snippet.length)) hits.push({ at, len: snippet.length, field });
  }
  hits.sort((a, b) => a.at - b.at);
  const out: Segment[] = [];
  let i = 0;
  for (const h of hits) {
    if (h.at > i) out.push({ text: text.slice(i, h.at) });
    out.push({ text: text.slice(h.at, h.at + h.len), field: h.field });
    i = h.at + h.len;
  }
  if (i < text.length) out.push({ text: text.slice(i) });
  return out;
}
