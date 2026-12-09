/** A draft chart of accounts for the exam, for an accountant to correct later. The headings are for reading only. */
const CHART = [
    // Assets
    ['1000', 'Bank'], ['1010', 'Petty cash'], ['1100', 'Grants receivable'], ['1110', 'Customers'], ['1120', 'Staff advances'],
    ['1200', 'Deposits paid'], ['1210', 'Prepayments'], ['1500', 'Computer equipment'], ['1510', 'Furniture and fittings'],
    ['1520', 'Laboratory equipment'], ['1590', 'Accumulated depreciation'], ['1900', 'Payments to be identified'],
    // Liabilities
    ['2000', 'Suppliers'], ['2010', 'Accrued expenses'], ['2020', 'Staff claims payable'], ['2030', 'Salaries payable'],
    ['2040', 'Statutory contributions payable'], ['2100', 'Grants received in advance'], ['2900', 'Receipts to be identified'],
    // Funds and income
    ['3000', 'Accumulated fund'], ['4000', 'Grant income'], ['4010', 'Training and service income'], ['4020', 'Interest received'],
    ['4090', 'Other income'],
    // Costs
    ['5000', 'Salaries and wages'], ['5010', 'Employer contributions'], ['5020', 'Staff training'], ['5030', 'Staff welfare and refreshments'],
    ['5100', 'Rent'], ['5110', 'Electricity and water'], ['5120', 'Telephone and internet'], ['5130', 'Cleaning and upkeep'],
    ['5200', 'Software and cloud services'], ['5210', 'Small computer equipment'], ['5220', 'Repairs and maintenance'],
    ['5300', 'Office supplies and printing'], ['5320', 'Postage and courier'], ['5400', 'Travel and accommodation'],
    ['5500', 'Events and venue hire'], ['5510', 'Publicity'], ['5600', 'Audit, legal and secretarial fees'],
    ['5610', 'Consultants and contractors'], ['5620', 'Laboratory supplies'], ['5700', 'Insurance'], ['5800', 'Bank charges'],
    ['5900', 'Depreciation'],
] as const;

/** One of the account codes above, so a reading can never name an account that is not on the chart. */
export type AccountCode = typeof CHART[number][0];
export const ACCOUNTS: { code: AccountCode; name: string }[] = CHART.map(([code, name]) => ({ code, name }));
export const ACCOUNT_CODES: AccountCode[] = ACCOUNTS.map((a) => a.code);
