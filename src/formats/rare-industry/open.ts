import { decodeText, inflate } from '../../core/bytes.ts';
import type { Open, Opened } from '../../core/types.ts';
const read: Open = async (id, input) => {
  const b = input.bytes;
  switch (id) {
    case 'ies': case 'eulumdat': return (await import('./light.ts')).lamp(id, b); case 'radiance-scene': return (await import('./light.ts')).radiance(b);
    case 'zemax-lens': return (await import('./optics.ts')).zmx(b); case 'codev-lens': return (await import('./optics.ts')).seq(b); case 'glass-catalog': return (await import('./optics.ts')).agf(b);
    case 'urdf': return (await import('./robots.ts')).urdf(b, input); case 'gazebo': return (await import('./robots.ts')).gazebo(b, input); case 'mjcf': return (await import('./robots.ts')).mjcf(b, input);
    case 'abb-rapid': return (await import('./robots.ts')).rapid(b); case 'kuka-krl': return (await import('./robots.ts')).krl(b, input); case 'fanuc-tp': return (await import('./robots.ts')).fanuc(b); case 'yaskawa-job': return (await import('./robots.ts')).jbi(b); case 'ur-script': return (await import('./robots.ts')).urscript(b);
    case 'ur-program': return (await import('./robots.ts')).urp(b[0] === 0x1f ? decodeText(await inflate(b, 'gzip', 1 << 28)) : decodeText(b));
    case 'opendrive': return (await import('./roads.ts')).xodr(b); case 'sumo-net': return (await import('./roads.ts')).sumo(b);
    case 'epanet': return (await import('./utility.ts')).epanet(b); case 'swmm': return (await import('./utility.ts')).swmm(b); case 'comtrade': return (await import('./utility.ts')).comtrade(b, input); case 'iec61850': return (await import('./utility.ts')).substation(b);
    case 'simulink': return (await import('./blocks.ts')).simulink(b); case 'modelica': return (await import('./modelica.ts')).modelica(b); case 'xcos': return (await import('./blocks.ts')).xcos(b);
    case 'rockwell-l5x': return (await import('./plc.ts')).l5x(b); case 'rockwell-l5k': return (await import('./plc.ts')).l5k(b); case 'plcopen': return (await import('./plc.ts')).plcopen(b); case 'twincat-object': return (await import('./plc.ts')).tcpou(b); case 'twincat-project': return (await import('./plc.ts')).tsproj(b); case 'step7-source': return (await import('./plc.ts')).step7(b);
    case 'can-dbc': return (await import('./vehicle.ts')).dbc(b); case 'can-kcd': return (await import('./vehicle.ts')).kcd(b); case 'lin-ldf': return (await import('./vehicle.ts')).ldf(b); case 'peak-symbols': return (await import('./vehicle.ts')).sym(b); case 'autosar': return (await import('./vehicle.ts')).arxml(b); case 'asap2': return (await import('./vehicle.ts')).a2l(b); case 'odx': return (await import('./vehicle.ts')).odx(b);
    case 'vector-asc': return (await import('./canlog.ts')).asc(b); case 'vector-blf': return (await import('./canlog.ts')).blf(b); case 'peak-trace': return (await import('./canlog.ts')).trc(b); case 'candump': return (await import('./canlog.ts')).candump(b); case 'asam-mdf': return (await import('./mdf.ts')).mdf(b);
    case 'fmu': return (await import('./sim.ts')).fmu(b); case 'labview-vi': return (await import('./sim.ts')).vi(b, input.name);
    case 'profibus-gsd': return (await import('./devices.ts')).gsd(b, input); case 'profinet-gsdml': return (await import('./devices.ts')).gsdml(b, input); case 'device-eds': return (await import('./devices.ts')).eds(b, input); case 'ethercat-esi': return (await import('./devices.ts')).esi(b); case 'io-link': return (await import('./devices.ts')).iodd(b, input);
    case 'tmy3': return (await import('./energy.ts')).tmy3(b); case 'tmy2': return (await import('./energy.ts')).tmy2(b); case 'pvsyst-module': return (await import('./energy.ts')).pan(b); case 'pvsyst-inverter': return (await import('./energy.ts')).ond(b); case 'wind-turbine': return (await import('./energy.ts')).wtg(b); case 'wasp-wind': return (await import('./energy.ts')).tab(b);
    case 'frequency-response': case 'speaker-impedance': case 'mic-calibration': return (await import('./sound.ts')).response(id, b); case 'eq-filters': return (await import('./sound.ts')).eq(b);
    case 'klarf': return (await import('./wafer.ts')).klarf(b); case 'stdf': return (await import('./wafer.ts')).stdf(b); case 'atdf': return (await import('./wafer.ts')).atdf(b); case 'wafer-map': return (await import('./wafer.ts')).binmap(b);
    case 'rinex-obs': return (await import('./field.ts')).obs(b); case 'rinex-nav': return (await import('./field.ts')).nav(b); case 'sp3': return (await import('./field.ts')).sp3(b); case 'survey-rw5': return (await import('./field.ts')).rw5(b); case 'survey-fbk': return (await import('./field.ts')).fbk(b);
    case 'marc': return (await import('./records.ts')).marc(b); case 'marcxml': return (await import('./records.ts')).marcxml(b); case 'mods': return (await import('./records.ts')).mods(b); case 'bibframe': return (await import('./records.ts')).bibframe(b); case 'lido': return (await import('./records.ts')).lido(b); case 'onix': return (await import('./records.ts')).onix(b);
    case 'ead': return (await import('./records.ts')).ead(b); case 'eac-cpf': return (await import('./records.ts')).eac(b); case 'alto': return (await import('./records.ts')).alto(b); case 'page-xml': return (await import('./records.ts')).pagexml(b); case 'ledes': return (await import('./records.ts')).ledes(b); case 'concordance': return (await import('./records.ts')).concordance(b);
    case 'jdf-ticket': return (await import('./press.ts')).jdf(b); case 'cip3-ppf': return (await import('./press.ts')).ppf(b); case 'dstv-nc': return (await import('./press.ts')).nc1(b);
  }
  throw new Error(`no reader for ${id}`);
};
const open: Open = async (id, input) => {
  let o: Opened;
  try { o = await read(id, input); } catch (e) { if ((e as Error)?.constructor === Error && (e as Error).message) throw e; throw new Error('This file is damaged or cut short, so it cannot be drawn.', { cause: e }); }
  for (const [k, v] of Object.entries(o.facts ?? {})) if (/\b(NaN|Infinity|undefined)\b/.test(String(v))) delete o.facts![k];
  return o;
};
export default open;
