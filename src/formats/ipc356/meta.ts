import type { Meta } from '../../core/types.ts';

export default [{
  id: 'ipc356', name: 'PCB test points (IPC-D-356)', group: 'electronics', ext: ['356', 'd356', 'ipc'],
  sniff: head => {
    if (head[0] !== 67 && head[0] !== 80 && head[0] !== 239 && head[0] !== 10 && head[0] !== 13) return false;
    const s = new TextDecoder().decode(head);
    return /^P +UNITS +(?:SI|CUST(?: +[01])?) *$/m.test(s)
      && /^3[126]7[ -~]{35}A\d\dX[+ -][ 0-9]{5}\dY[+ -][ 0-9]{5}\d/m.test(s);
  },
}] satisfies Meta[];
