// The binary arithmetic coder every part of a DjVu file is written with, and the block-sorting compressor built on it. After the published DjVu 3 specification.
import type { Bytes } from '../../core/types.ts';
import { concat } from '../../core/bytes.ts';

const hex = (s: string, n: number) => Uint16Array.from({ length: s.length / n }, (_, i) => parseInt(s.substr(i * n, n), 16));
const DELTA = hex('8000800080006bbd6bbd5d455d4551b951b9481348133fd53fd538b138b1327532752cfd2cfd2825282523ab23ab1f871f871bbb1bbb1845184515231523125312530fcf0fcf0d950d950b9d0b9d09e309e3086108610711071105f105f104f904f9042504250371037102d902d90259025901ed01ed0193019301490149010b010b00d500d500a500a5007b007b00570057003b003b00230023001300130007000700010001569524ee80000d30481a04813579017a24ef007b1978002810ca000d0b5d0034078a00a0050f0117035801ea023401440173023400f5035300a105c5011a03cf01aa0285028601ab03d3011a05c500ba08ad007a0ccc01eb130202e61b81045e24ef0690286509de39870dc82c9910ca3b5f0b5d5695078a8000050f24ee03580d30023404810173017a00f5007b00a10028011a000d01aa0034028600a003d3011705c501ea08ad01440ccc0234130203531b8105c524ef03cf2b740285201d01ab1715011a0fb700ba0a6701eb06e702e60496045e030d0690020609de01550dc800e12b740094201d0188171502520fb703830a67054706e707e204960bc0030d1178020619da015524ef00e1320e0094432a0188447d02525ece038380000547481a07e235790bc024ef1178197819da286524ef3987320e2c99432a3b5f447d56955ece800080005695481a481a', 4);
const THETA = new Uint16Array(256); THETA.set(hex('00000000000010a510a51f281f282bd32bd336e336e3408c408c48fd48fd505d505d56d056d05c715c71615b615b65a565a5696269626ca26ca26f746f7471e671e67404740475d675d67768776878c278c279ea79ea7ae77ae77bbe7bbe7c757c757d0f7d0f7d917d917dfe7dfe7e5a7e5a7ea67ea67ee67ee67f1a7f1a7f457f457f6b7f6b7f8d7f8d7faa7faa7fc37fc37fd77fd77fe77fe77ff27ff27ffa7ffa7fff7fff', 4));
const UP = hex('54030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f404142434445464748494a4b4c4d4e4f505152515209560558595a5b5c5d5e5f606152634c65466742696a6b426d3c6f38457241743d763978357a317c2b48273c21381d341730172a8926158c0f8e09908d92939495969798999a9b469d42513e4b3a45364132a72c41283b22371eaf18b1b2b3b4b5b6b7b845ba3bbc37be33c02fc229c425c6c748c93ecb3acd36cf32d12ed328d524d71ed91adb14470e3d0e390835e431e62de827ea238a1d1819f013160d100d0a07f4f90a59e6', 2);
const DOWN = hex('9104030102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f404142434445464748494a4b4c4d4e4f5055e206b08f8a8d708768856481627f487d667b3c796e776c7536733071863b84378233802f7e293e25421f361932832e11280f8807208bac09aa55a8f8a6f7a4c5a25fa0ad9ea59ca13c9f384734a3303b2aab26a920351a2faec112bfdebddabbd8b9d63dd435d231d02dce27ccc3ca1fc8f340ef38ed34eb30e92ce726e522e31ce116df10dddc3f0837e033022f572bf625f421ee1bec15100f08f1f2070af5020153fa028ff6', 2);

export class ZP {
  private a = 0; private c: number; private p = 2; private bits = 0; private n = 0; private b: Bytes; private over = 0;
  constructor(b: Bytes) { this.b = b; this.c = (b[0] ?? 255) << 8 | (b[1] ?? 255); }
  private shift() {
    // Past the end the stream is all ones. A damaged file would read them for ever.
    do { if (!this.n) { if (this.p < this.b.length) this.bits = this.b[this.p++]; else { this.bits = 255; if (++this.over > 256) throw new Error('This page is cut short'); } this.n = 8; } this.a = this.a * 2 & 0xffff; this.c = (this.c * 2 | this.bits >> --this.n & 1) & 0xffff; } while (this.a >= 0x8000);
  }
  /** One decision, learning in k[i]. */
  bit(k: Uint8Array, i: number): number {
    const s = k[i]; let z = this.a + DELTA[s]; const d = 0x6000 + (z + this.a >> 2); if (z > d) z = d; let r = s & 1;
    if (this.c >= z) { if (z >= 0x8000 && this.a >= THETA[s]) k[i] = UP[s]; this.a = z; } else { r ^= 1; this.a += 0x10000 - z; this.c += 0x10000 - z; k[i] = DOWN[s]; }
    if (this.a >= 0x8000) this.shift(); return r;
  }
  private plain(z: number) { let r = 0; if (this.c >= z) this.a = z; else { r = 1; this.a += 0x10000 - z; this.c += 0x10000 - z; } if (this.a >= 0x8000) this.shift(); return r; }
  raw() { return this.plain(0x8000 + (this.a >> 1)); }
  /** The slightly different even chance used for pictures. */
  sign() { return this.plain(0x8000 + (this.a * 3 >> 3)); }
}

export function bzz(b: Bytes, max = 1 << 26): Uint8Array {
  const z = new ZP(b), k = new Uint8Array(300), out: Uint8Array[] = []; let total = 0;
  const raw = (n: number) => { let v = 1; while (v < 1 << n) v = v * 2 + z.raw(); return v - (1 << n); }, tree = (at: number, n: number) => { let v = 1; while (v < 1 << n) v = v * 2 + z.bit(k, at + v - 1); return v - (1 << n); };
  for (;;) {
    const n = raw(24); if (!n) break; if (n > 4 << 20 || (total += n) > max) throw new Error('This part is damaged');
    const speed = z.raw() ? z.raw() ? 2 : 1 : 0, mtf = Uint8Array.from({ length: 256 }, (_, i) => i), freq = [0, 0, 0, 0], data = new Uint8Array(n); let add = 4, no = 3, mark = -1;
    for (let i = 0; i < n; i++) {
      const c = Math.min(no, 2);
      if (z.bit(k, c)) no = 0; else if (z.bit(k, c + 3)) no = 1; else { no = 256; for (let g = 1, at = 6; g < 8; at += 1 << g, g++) if (z.bit(k, at)) { no = (1 << g) + tree(at + 1, g); break; } }
      if (no === 256) { if (mark >= 0) throw new Error('This part is damaged'); mark = i; continue; }
      const s = data[i] = mtf[no]; add += add >> speed; if (add > 0x10000000) { add >>= 24; for (let j = 0; j < 4; j++) freq[j] >>= 24; }
      const f = no < 4 ? add + freq[no] : add; let j = no; while (j > 3) { mtf[j] = mtf[j - 1]; j--; } while (j > 0 && f >= freq[j - 1]) { mtf[j] = mtf[j - 1]; freq[j] = freq[j - 1]; j--; } mtf[j] = s; freq[j] = f;
    }
    if (mark < 1) throw new Error('This part is damaged');
    const pos = new Uint32Array(n), count = new Uint32Array(256); for (let i = 0; i < n; i++) if (i !== mark) pos[i] = count[data[i]]++;
    let last = 1; for (let i = 0; i < 256; i++) { const c = count[i]; count[i] = last; last += c; }
    const o = new Uint8Array(n - 1); let at = 0; for (let i = n - 2; i >= 0; i--) { const c = data[at]; o[i] = c; at = count[c] + pos[at]; } out.push(o);
  }
  return concat(out);
}
