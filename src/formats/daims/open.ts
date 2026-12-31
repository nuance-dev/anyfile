import type { Cell, Open } from '../../core/types.ts';

// DATA Act Broker File A. Column order varies. The Broker publishes both long and short headings.
const identity = [
  ['AllocationTransferAgencyIdentifier', 'allocation_transfer_agency'],
  ['AgencyIdentifier', 'agency_identifier'],
  ['BeginningPeriodOfAvailability', 'beginning_period_of_availa'],
  ['EndingPeriodOfAvailability', 'ending_period_of_availabil'],
  ['AvailabilityTypeCode', 'availability_type_code'],
  ['MainAccountCode', 'main_account_code'],
  ['SubAccountCode', 'sub_account_code'],
];
const balances = [
  ['TotalBudgetaryResources_CPE', 'total_budgetary_resources_cpe', 'Budget', 'Total resources'],
  ['ObligationsIncurredTotalByTAS_CPE', 'obligations_incurred_total_cpe', 'Status', 'Obligations incurred'],
  ['UnobligatedBalance_CPE', 'unobligated_balance_cpe', 'Status', 'Unobligated balance'],
  ['StatusOfBudgetaryResourcesTotal_CPE', 'status_of_budgetary_resour_cpe', 'Status', 'Reported status total'],
  ['GrossOutlayAmountByTAS_CPE', 'gross_outlay_amount_by_tas_cpe', 'Outlays', 'Gross outlays'],
  ['DeobligationsRecoveriesRefundsOfPriorYearByTAS_CPE', 'deobligations_recoveries_r_cpe', 'Prior year', 'Deobligations, recoveries and refunds'],
];
const funding = [
  ['BudgetAuthorityAppropriatedAmount_CPE', 'budget_authority_appropria_cpe', 'Resources', 'Appropriations'],
  ['BudgetAuthorityUnobligatedBalanceBroughtForward_FYB', 'budget_authority_unobligat_fyb', 'Resources', 'Brought forward at year start'],
  ['AdjustmentsToUnobligatedBalanceBroughtForward_CPE', 'adjustments_to_unobligated_cpe', 'Resources', 'Adjustments to opening balance'],
  ['OtherBudgetaryResourcesAmount_CPE', 'other_budgetary_resources_cpe', 'Resources', 'Other resources'],
  ['BorrowingAuthorityAmountTotal_CPE', 'borrowing_authority_amount_cpe', 'Other resources', 'Borrowing authority'],
  ['ContractAuthorityAmountTotal_CPE', 'contract_authority_amount_cpe', 'Other resources', 'Contract authority'],
  ['SpendingAuthorityfromOffsettingCollectionsAmountTotal_CPE', 'spending_authority_from_of_cpe', 'Other resources', 'Spending authority from offsetting collections'],
];

const amounts = [...balances, ...funding];

// No embedded delimiters or newlines in the twenty code and decimal fields.
function fields(line: string) {
  if (line.length > 2048) throw new Error('File A line too long');
  const cells = line.split(',', 21);
  if (cells.length !== 20) throw new Error('Expected 20 File A fields');
  return cells.map(s => s.trim().replace(/^"([^"]*)"$/, '$1').trim());
}

function code(s: string, width: number) {
  if (!/^\d+$/.test(s) || s.length > width) throw new Error('Invalid Treasury account code');
  return s.padStart(width, '0');
}

function account([transfer, agency, begin, end, type, main, sub]: string[]) {
  if (type ? !/^[AFX]$/.test(type) || begin || end : !/^\d{4}$/.test(begin) || !/^\d{4}$/.test(end) || begin > end)
    throw new Error('Invalid account availability');
  const owner = (transfer ? code(transfer, 3) + '-' : '') + code(agency, 3);
  const period = type || (begin === end ? begin : begin + '/' + end);
  return owner + ' ' + period + ' ' + code(main, 4) + '.' + code(sub, 3);
}

// Numeric table cells round to 12 significant figures. Keep every cent, even on large accounts.
function cents(s: string) {
  if (s.length > 21 || !/^[+-]?\d+(?:\.\d{1,2})?$/.test(s)) throw new Error('Invalid File A amount');
  const [whole, fraction = ''] = s.split('.');
  return BigInt(whole + fraction.padEnd(2, '0'));
}
const grouped = new Intl.NumberFormat('en-US');
function usd(n: bigint) {
  const abs = n < 0n ? -n : n;
  return (n < 0n ? '-' : '') + grouped.format(abs / 100n) + '.' + String(abs % 100n).padStart(2, '0');
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('File A exceeds 8 MiB');
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes).split(/\r\n?|\n/, 20003);
  if (lines.at(-1) === '') lines.pop();
  if (lines.length > 20001) throw new Error('Too many File A rows');
  const header = fields(lines[0] ?? '').map(s => s.toLowerCase());
  const order = [...identity, ...amounts].map(([long, short]) => header.findIndex(h => h === long.toLowerCase() || h === short));
  if (order.includes(-1) || lines.length < 2) throw new Error('Incomplete File A');

  const balanceRows: Cell[][] = [['Treasury account', 'Resources', 'Obligations', 'Unobligated', 'Status total', 'Gross outlays', 'Prior-year deobligations, recoveries and refunds']];
  const fundingRows: Cell[][] = [['Treasury account', 'Appropriations', 'Brought forward', 'Adjustments', 'Other resources', 'Borrowing authority', 'Contract authority', 'Offsetting collections']];
  const differences: Cell[][] = [['Treasury account', 'Check', 'Reported', 'Component sum', 'Reported − sum']];
  const seen = new Set<string>(), totals = amounts.map(() => 0n), active = amounts.map(() => 0);
  for (let i = 1; i < lines.length; i++) {
    const row = fields(lines[i]), values = order.map(j => row[j]);
    const tas = account(values);
    if (seen.has(tas)) throw new Error('Repeated Treasury account');
    seen.add(tas);
    const money = values.slice(identity.length).map(cents);
    money.forEach((n, j) => { totals[j] += n; if (n !== 0n) active[j]++; });
    const status = money.slice(0, balances.length), sources = money.slice(balances.length);
    balanceRows.push([tas, ...status.map(usd)]);
    fundingRows.push([tas, ...sources.map(usd)]);

    // Broker A3 and A4. A2 needs an external SF 133 amount and cannot be inferred here.
    const check = (name: string, reported: bigint, sum: bigint) => {
      if (reported !== sum) differences.push([tas, name, usd(reported), usd(sum), usd(reported - sum)]);
    };
    const [, obligations, unobligated, reportedStatus] = status;
    const [, , , other, borrowing, contracts, collections] = sources;
    check('A3 · Other resources', other, borrowing + contracts + collections);
    check('A4 · Status total', reportedStatus, obligations + unobligated);
  }
  const categories: Cell[][] = [['Group', 'Category', 'Total (USD)', 'Nonzero accounts']];
  amounts.forEach(([, , group, label], i) => categories.push([group, label, usd(totals[i]), active[i]]));
  const sheets = [
    { name: 'Balances (USD)', header: true, rows: balanceRows, widths: [195, 104, 104, 104, 104, 104, 336] },
    { name: 'Funding (USD)', header: true, rows: fundingRows },
    { name: 'Categories', header: true, rows: categories },
  ];
  if (differences.length > 1) sheets.push({ name: 'Differences (USD)', header: true, rows: differences });
  return { view: { kind: 'table', sheets }, facts: {
    'Treasury accounts': seen.size, 'A3 and A4 differences': differences.length - 1,
    'Amounts': 'US dollars at period end, except balances brought forward at fiscal year start',
  } };
};
export default open;
