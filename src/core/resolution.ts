// A window can move to another display without its CSS size changing.
// The old query stops matching only once, so listen again at the new density.
export function watchResolution(redraw: () => void) {
  const current = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
  let query = current();
  const change = () => {
    query.removeEventListener('change', change);
    query = current();
    query.addEventListener('change', change);
    redraw();
  };
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}
