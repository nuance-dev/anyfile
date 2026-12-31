import type { Meta } from '../../core/types.ts';

export default [{
  id: 'tsf', name: 'Monash forecasting time series', ext: ['tsf'], group: 'table',
  sniff: head => {
    const s = new TextDecoder().decode(head);
    // @attribute and @data alone are also used in Weka ARFF.
    return /^[ \t]*@attribute[ \t]+\S+[ \t]+(?:string|numeric|date)\b/im.test(s) &&
      /^[ \t]*@(?:frequency|horizon|equallength)[ \t]+\S/im.test(s) && /^[ \t]*@data[ \t]*$/im.test(s);
  },
}] satisfies Meta[];
