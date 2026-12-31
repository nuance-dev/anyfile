import type { Meta } from '../../core/types.ts';

export default [{
  id: 'daims-a', name: 'US Treasury appropriations (DATA Act File A)', ext: [], names: ['appropriations.csv'], group: 'table',
  sniff: head => {
    const line = new TextDecoder().decode(head.subarray(0, 2048)).split(/[\r\n]/, 1)[0].toLowerCase();
    if (!line.includes('obligat')) return false;
    const cells = line.split(',', 21);
    if (cells.length !== 20) return false;
    const fields = new Set(cells.map(s => s.trim().replace(/^"([^"]*)"$/, '$1').trim()));
    return fields.size === 20 && (fields.has('agencyidentifier') && fields.has('totalbudgetaryresources_cpe')
      && fields.has('obligationsincurredtotalbytas_cpe') && fields.has('grossoutlayamountbytas_cpe')
      || fields.has('agency_identifier') && fields.has('total_budgetary_resources_cpe')
      && fields.has('obligations_incurred_total_cpe') && fields.has('gross_outlay_amount_by_tas_cpe'));
  },
}] satisfies Meta[];
