// Fields: instructions with a result the program worked out when it last saved. The result is shown; links keep their target.
interface Open { code: string; result: boolean; kind: string; link?: string; hidden: boolean }
export class Fields {
  private stack: Open[] = [];
  get hidden() { return this.stack.some(f => !f.result || f.hidden); }
  get link() { for (let i = this.stack.length - 1; i >= 0; i--) if (this.stack[i].link) return this.stack[i].link; }
  get kind() { return this.stack.at(-1)?.kind ?? ''; }
  begin() { if (this.stack.length < 200) this.stack.push({ code: '', result: false, kind: '', hidden: false }); }
  code(t: string) { const f = this.stack.at(-1); if (f && !f.result && f.code.length < 4000) f.code += t; }
  split(): string { const f = this.stack.at(-1); if (!f) return ''; f.result = true; const s = this.settle(f); return this.hidden ? '' : s; }
  end(): string { const f = this.stack.pop(); if (!f || f.result) return ''; const s = this.settle(f); return this.hidden ? '' : s; }
  private settle(f: Open): string {
    const c = f.code.trim(); f.kind = (/^\\?\w+/.exec(c)?.[0] ?? '').toUpperCase(); const q = (s: string) => s.replace(/\\\\/g, '\\');
    if (f.kind === 'HYPERLINK') { const to = /^\S+\s+(?:\\[a-z]\s+)*(?:"([^"]*)"|([^\s\\"]\S*))/i.exec(c), at = /\\l\s+(?:"([^"]*)"|(\S+))/i.exec(c), url = to && !/^HYPERLINK\s+\\l/i.test(c) ? q(to[1] ?? to[2] ?? '') : '', mark = at ? at[1] ?? at[2] : ''; if (/^(https?|mailto|ftp|tel):/i.test(url)) f.link = url + (mark && !url.includes('#') ? '#' + mark : ''); else if (/^www\./i.test(url)) f.link = 'http://' + url; else if (!url && mark) f.link = '#b-' + mark; }
    else if (f.kind === 'REF' || f.kind === 'PAGEREF') { const m = /^\w+\s+(\S+)/.exec(c); if (m && /\\h/.test(c)) f.link = '#b-' + m[1]; }
    else if (/^(XE|TC|TA|RD|SET|PRIVATE|ASK|FILLIN|COMMENTS)$/.test(f.kind) && f.kind !== 'COMMENTS') f.hidden = true;
    else if (f.kind === 'FORMCHECKBOX') return '\u2610'; else if (f.kind === 'SYMBOL') { const m = /^\w+\s+(0x[\da-f]+|\d+)/i.exec(c); if (m && !f.result) return String.fromCharCode(+m[1]); }
    else if (f.kind === 'MACROBUTTON' || f.kind === 'GOTOBUTTON') return c.replace(/^\S+\s+\S+\s*/, '');
    return '';
  }
}
