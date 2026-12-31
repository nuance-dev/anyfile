import type { Open } from '../../core/types.ts';

const HOME: Record<string, () => Promise<{ default: Open }>> = {
  sports: () => import('./sports.ts'), fit: () => import('./fit.ts').then(m => ({ default: (_: string, f) => m.default(f) })), logs: () => import('./logs.ts'), air: () => import('./air.ts'), stories: () => import('./stories.ts'), drone: () => import('./drone.ts'), dive: () => import('./dive.ts'), town: () => import('./town.ts'),
};
const WHERE = Object.fromEntries(Object.entries({
  sports: 'gpx tcx garmin-crs garmin-hst pwx fitlog suunto-sml zwo loc lmx rtz', fit: 'fit', logs: 'nmea igc ozi-plt ozi-wpt ozi-rte compegps-trk compegps-wpt compegps-rte geo-wpt itn vbo g1000 acmi basestation owntracks ais erg trainer-mrc',
  air: 'openair sua openaip cup cupx xctsk xcsoar-task garmin-fpl msfs-pln fs9-pln lnmpln xplane-fms flightgear-plan qgc-plan qgc-waypoints inav-mission litchi ov2', stories: 'google-records google-semantic google-timeline strava polar-json goldencheetah aircraft-trace gbfs suunto-json',
  drone: 'ulog dataflash dataflash-text tlog dji-srt airdata gpmf ubx', dive: 'uddf subsurface dl7', town: 'gtfs gtfs-rt',
}).flatMap(([k, ids]) => ids.split(' ').map(i => [i, k])));
// What people read is a sentence, not where a parser stumbled.
const open: Open = async (id, f) => { const m = await HOME[WHERE[id]](); try { return await m.default(id, f); } catch (e) { const s = e instanceof Error ? e.message : ''; throw /^[A-Z][^{}"]*\.$/.test(s) ? e : new Error('This file is cut short or damaged.', { cause: e }); } };
export default open;
