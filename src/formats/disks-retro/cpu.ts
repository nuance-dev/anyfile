import type { Bytes } from '../../core/types.ts';
// 6502, by column: every operation with its way of addressing. Operations the maker never documented are left as bytes.
const OPS: (string | undefined)[] = Array(256);
const set = (s: string) => s.split(';').forEach(r => { const [n, ...m] = r.split(' '); for (const x of m) { const [c, a] = x.split(':'); OPS[parseInt(c, 16)] = `${n}${a}`; } });
set('adc 69:# 65:z 75:zx 6d:a 7d:ax 79:ay 61:ix 71:iy;and 29:# 25:z 35:zx 2d:a 3d:ax 39:ay 21:ix 31:iy;asl 0a:A 06:z 16:zx 0e:a 1e:ax;bcc 90:r;bcs b0:r;beq f0:r;bit 24:z 2c:a;bmi 30:r;bne d0:r;bpl 10:r;brk 00:i;bvc 50:r;bvs 70:r;clc 18:i;cld d8:i;cli 58:i;clv b8:i;cmp c9:# c5:z d5:zx cd:a dd:ax d9:ay c1:ix d1:iy;cpx e0:# e4:z ec:a;cpy c0:# c4:z cc:a;dec c6:z d6:zx ce:a de:ax;dex ca:i;dey 88:i;eor 49:# 45:z 55:zx 4d:a 5d:ax 59:ay 41:ix 51:iy;inc e6:z f6:zx ee:a fe:ax;inx e8:i;iny c8:i;jmp 4c:a 6c:in;jsr 20:a;lda a9:# a5:z b5:zx ad:a bd:ax b9:ay a1:ix b1:iy;ldx a2:# a6:z b6:zy ae:a be:ay;ldy a0:# a4:z b4:zx ac:a bc:ax;lsr 4a:A 46:z 56:zx 4e:a 5e:ax;nop ea:i;ora 09:# 05:z 15:zx 0d:a 1d:ax 19:ay 01:ix 11:iy;pha 48:i;php 08:i;pla 68:i;plp 28:i;rol 2a:A 26:z 36:zx 2e:a 3e:ax;ror 6a:A 66:z 76:zx 6e:a 7e:ax;rti 40:i;rts 60:i;sbc e9:# e5:z f5:zx ed:a fd:ax f9:ay e1:ix f1:iy;sec 38:i;sed f8:i;sei 78:i;sta 85:z 95:zx 8d:a 9d:ax 99:ay 81:ix 91:iy;stx 86:z 96:zy 8e:a;sty 84:z 94:zx 8c:a;tax aa:i;tay a8:i;tsx ba:i;txa 8a:i;txs 9a:i;tya 98:i');
const h = (n: number, w: number) => n.toString(16).padStart(w, '0');
/** Machine code as an assembler listing. */
export function mos(b: Bytes, org: number, from = 0, most = 40000): string {
  const out: string[] = []; let p = from;
  while (p < b.length && out.length < most) {
    let z = p; while (z < b.length && b[z] === b[p]) z++; if (z - p > 7) { out.push(`${h(org + p & 0xffff, 4)}            .fill ${z - p}, $${h(b[p], 2)}`); p = z; continue; }
    const o = OPS[b[p]], op = o?.slice(0, 3), m = o?.slice(3) ?? '', n = !o ? 1 : /^(a|ax|ay|in)$/.test(m) ? 3 : m === 'i' || m === 'A' ? 1 : 2, pc = org + p & 0xffff;
    if (!o || p + n > b.length) { out.push(`${h(pc, 4)}  ${h(b[p], 2)}        .byte $${h(b[p], 2)}`); p++; continue; }
    const v = n === 3 ? b[p + 1] | b[p + 2] << 8 : b[p + 1] ?? 0, x = `$${h(v, n === 3 ? 4 : 2)}`, arg = { i: '', A: '', '#': `#${x}`, z: x, zx: `${x},x`, zy: `${x},y`, a: x, ax: `${x},x`, ay: `${x},y`, ix: `(${x},x)`, iy: `(${x}),y`, in: `(${x})`, r: `$${h(pc + 2 + (v << 24 >> 24) & 0xffff, 4)}` }[m] ?? '';
    out.push(`${h(pc, 4)}  ${[...b.subarray(p, p + n)].map(c => h(c, 2)).join(' ').padEnd(8)}  ${op}${arg ? ' ' + arg : ''}`); p += n;
  }
  return out.join('\n');
}
