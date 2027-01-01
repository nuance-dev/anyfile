import type { Meta } from '../../core/types.ts';

// Both reporters produce ordinary JSON. An empty array alone cannot identify Pa11y.
const utf8 = new TextDecoder();
export default [
  { id: 'axe-results', name: 'axe-core accessibility results', group: 'web', ext: [], sniff: h => {
    const s = utf8.decode(h);
    // The command line tool writes a list of pages; test suites wrap the same record in their own.
    return /^\s*(?:\[\s*)?\{/.test(s) && /"testEngine"\s*:\s*\{[^{}]*"name"\s*:\s*"axe-core"/.test(s)
      && /"(?:violations|passes|incomplete|inapplicable)"\s*:\s*\[/.test(s);
  } },
  { id: 'pa11y-results', name: 'Pa11y accessibility issues', group: 'web', ext: [], sniff: h => {
    const s = utf8.decode(h);
    return /^\s*\[\s*\{/.test(s) && /"typeCode"\s*:\s*[123]\b/.test(s) && /"runnerExtras"\s*:\s*\{/.test(s)
      && /"runner"\s*:\s*"/.test(s) && /"selector"\s*:\s*"/.test(s) && /"context"\s*:\s*"/.test(s);
  } },
] satisfies Meta[];
