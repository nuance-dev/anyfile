import { useMemo, useState } from 'react';

const names = { 0: 'red', 60: 'yellow', 120: 'green', 200: 'sky', 280: 'violet' };

function nameOf(hue) {
  const near = Object.keys(names).reduce((a, b) =>
    Math.abs(b - hue) < Math.abs(a - hue) ? b : a,
  );
  return names[near];
}

export default function ColourPicker({ onPick }) {
  const [hue, setHue] = useState(200);
  const colour = useMemo(() => `oklch(70% 0.18 ${hue})`, [hue]);

  return (
    <section className="picker" style={{ '--colour': colour }}>
      <div className="swatch" aria-label={colour} />
      <input
        type="range"
        min={0}
        max={359}
        value={hue}
        onChange={(event) => setHue(+event.target.value)}
      />
      {hue > 330 && <p>Nearly all the way round.</p>}
      <button onClick={() => onPick?.(colour)}>Use {nameOf(hue)}</button>
    </section>
  );
}
