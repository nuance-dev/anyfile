import { useMemo, useState } from 'react';

interface Props {
  name: string;
  hue: number;
  steps?: number;
}

export function PaletteCard({ name, hue, steps = 6 }: Props) {
  const [copied, setCopied] = useState<string | null>(null);
  const shades = useMemo(
    () => Array.from({ length: steps }, (_, i) => `oklch(${0.95 - i * 0.13} ${0.04 + i * 0.03} ${hue})`),
    [hue, steps],
  );

  async function copy(shade: string) {
    await navigator.clipboard.writeText(shade);
    setCopied(shade);
  }

  return (
    <article className="palette">
      <h2>{name}</h2>
      <ul>
        {shades.map((shade) => (
          <li key={shade}>
            <button style={{ background: shade }} onClick={() => copy(shade)} aria-label={`Copy ${shade}`}>
              {copied === shade && <span>Copied</span>}
            </button>
          </li>
        ))}
      </ul>
    </article>
  );
}
