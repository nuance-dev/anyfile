// The 255 numbered colours of AutoCAD. 1 to 9 by hand, 250 up greys, the rest a wheel of 24 hues in 5 depths, full and half strong.
const FIRST = [0, 0xff0000, 0xffff00, 0x00ff00, 0x00ffff, 0x0000ff, 0xff00ff, 0xffffff, 0x808080, 0xc0c0c0], GREY = [0x333333, 0x505050, 0x696969, 0x828282, 0xbebebe, 0xffffff], DEEP = [255, 165, 127, 76, 38];
export const ACI: number[] = Array.from({ length: 256 }, (_, i) => {
  if (i < 10) return FIRST[i]; if (i >= 250) return GREY[i - 250]; const h = (Math.floor(i / 10) - 1) / 4, v = DEEP[(i % 10) >> 1], half = i & 1, x = 1 - Math.abs(h % 2 - 1), s = Math.floor(h), c = [[1, x, 0], [x, 1, 0], [0, 1, x], [0, x, 1], [x, 0, 1], [1, 0, x]][s];
  return c.reduce((a, k) => a * 256 + Math.floor((half ? .5 + k / 2 : k) * v + 1e-6), 0);
});
