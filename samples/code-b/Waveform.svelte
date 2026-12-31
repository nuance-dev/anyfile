<script lang="ts">
  import { spring } from 'svelte/motion';

  let { samples, colour = 'tomato' }: { samples: number[]; colour?: string } = $props();

  let hovered = $state<number | null>(null);
  const peak = $derived(Math.max(...samples, 0.01));
  const scale = spring(0, { stiffness: 0.08, damping: 0.3 });

  $effect(() => {
    scale.set(1);
    return () => scale.set(0);
  });
</script>

<svg viewBox="0 0 {samples.length * 4} 100" role="img" aria-label="Waveform">
  {#each samples as sample, i (i)}
    {@const height = (sample / peak) * 96 * $scale}
    <rect
      x={i * 4}
      y={50 - height / 2}
      width="3"
      {height}
      rx="1.5"
      fill={hovered === i ? 'black' : colour}
      onpointerenter={() => (hovered = i)}
    />
  {:else}
    <text x="0" y="50">Silence</text>
  {/each}
</svg>

{#if hovered !== null}
  <p>{(samples[hovered] * 100).toFixed(0)}%</p>
{/if}

<style>
  svg { width: 100%; height: 6rem; }
</style>
