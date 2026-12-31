import type { Meta } from '../../core/types.ts';

export default [{
  id: 'jmeter-results', name: 'Test results, JMeter', ext: ['jtl'], group: 'code',
  sniff(head) {
    const s = new TextDecoder().decode(head.subarray(0, 4096)).trimStart();
    if (/^(?:<\?xml\s[^?]*\?>\s*)?<testResults\s/.test(s)) {
      const sample = s.match(/<(?:httpSample|sample)\s[^>]*>/)?.[0] ?? '';
      return /\slb=/.test(sample) && /\ss=["'](?:true|false)["']/.test(sample);
    }
    const fields = s.split(/[\r\n]/, 1)[0].split(/[,;\t]/);
    return ['elapsed', 'label', 'success', 'responseCode'].every(k => fields.includes(k));
  },
}] satisfies Meta[];
