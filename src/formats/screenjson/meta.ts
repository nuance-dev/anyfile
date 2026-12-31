import type { Meta } from '../../core/types.ts';

const formats: Meta[] = [{
  id: 'screenjson', name: 'ScreenJSON screenplay', ext: ['json'], group: 'document',
  sniff(head) {
    const t = new TextDecoder().decode(head);
    return /^\s*\{/.test(t) && /"version"\s*:\s*"\d+\.\d+\.\d+"/.test(t) &&
      /"authors"\s*:\s*\[/.test(t) && /"lang"\s*:/.test(t) &&
      /"document"\s*:\s*\{/.test(t) && /"scenes"\s*:\s*\[/.test(t) &&
      /"heading"\s*:\s*\{/.test(t) && /"setting"\s*:/.test(t);
  },
}];
export default formats;
