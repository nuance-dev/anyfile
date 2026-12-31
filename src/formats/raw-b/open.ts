import type { Open } from '../../core/types.ts';
import { develop, developSensor } from '../raw-a/engine.ts';
import { rd175 } from './rd175.ts';
const open: Open = (id, { bytes }) => id === 'mdc' ? developSensor(rd175(bytes), { camera: 'Minolta RD-175', facts: { 'White balance': undefined } }) : develop(bytes);
export default open;
