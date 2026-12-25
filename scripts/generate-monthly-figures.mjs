#!/usr/bin/env node
/**
 * Example monthly figures for the Full-year sample (DEMO-003, 2025): a budget, and the figures of a management report with two
 * deliberate slips. Made from the sample's own bank history, so nothing in them is real. Run: node scripts/generate-monthly-figures.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'public/demo/full-year', [head, ...rows] = readFileSync(`${dir}/demo-bank-history-2024-01-to-2025-12-myr.csv`, 'utf8').trim().split('\n').map(l => [...l.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => m[1] ?? m[2]));
const at = n => head.indexOf(n), sums = new Map();
for (const r of rows) { const month = r[at('StatementMonth')]; if (month < '2025') continue; const cents = Math.round(Number(r[at('SignedCashMovementMYR')]) * 100), key = `${r[at('BusinessCategoryLabel')].replace('Interest income', 'Interest received')}|${cents < 0 ? 'Debit' : 'Credit'}`; if (!sums.has(key)) sums.set(key, new Map()); const m = sums.get(key); m.set(month, (m.get(month) ?? 0) + Math.abs(cents)); }
const months = Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`), PLAN = { 'Sales receipts': 1.06, 'Trade receipts': 0.97, Payroll: 1, Materials: 0.9, Utilities: 0.94, Delivery: 1.08 };
const usual = [...sums].filter(([, m]) => m.size >= 6).sort(([a], [b]) => a.localeCompare(b)), budget = ['Month,Category,Direction,Budget'], report = ['Month,Category,Direction,Reported'];
for (const month of months) for (const [key, m] of usual) {
    const [category, direction] = key.split('|'), mean = [...m.values()].reduce((a, b) => a + b, 0) / 12;
    const planned = Math.round(mean * (PLAN[category] ?? 1) / 10000) * 100;
    if (planned) budget.push(`${month},${category},${direction},${planned.toFixed(2)}`);
}
for (const [key, m] of [...sums].sort(([a], [b]) => a.localeCompare(b))) for (const [month, cents] of [...m].sort()) {
    const [category, direction] = key.split('|'), slip = category === 'Utilities' && month === '2025-05' ? 35000 : category === 'Materials' && month === '2025-09' ? -120000 : 0;
    report.push(`${month},${category},${direction},${((cents + slip) / 100).toFixed(2)}`);
}
writeFileSync(`${dir}/demo-budget-2025-fy-myr.csv`, `${budget.join('\n')}\n`); writeFileSync(`${dir}/demo-management-report-2025-fy-myr.csv`, `${report.join('\n')}\n`);
console.log(budget.length - 1, 'budget rows,', report.length - 1, 'reported rows');
