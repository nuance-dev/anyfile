import type { Meta } from '../../core/types.ts';

const meta: Meta[] = [{
  id: 'opentripplanner', name: 'OpenTripPlanner journeys', ext: ['json'], group: 'map',
  sniff: head => {
    const s = new TextDecoder().decode(head.subarray(0, 65536));
    return /^\s*\{/.test(s) && /"requestParameters"\s*:\s*\{/.test(s) && /"plan"\s*:\s*\{/.test(s)
      && /"itineraries"\s*:\s*\[\s*\{/.test(s) && /"walkTime"\s*:/.test(s) && /"legs"\s*:\s*\[\s*\{/.test(s);
  },
}];
export default meta;
