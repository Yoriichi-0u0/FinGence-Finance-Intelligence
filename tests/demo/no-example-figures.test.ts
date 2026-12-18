import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

/** The first design's pages showed made-up figures. They are gone, and nothing may bring such figures back beside real ones. */
describe('no page has example figures', () => {
    const code = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'app', 'components', 'lib'], { encoding: 'utf8' }).split('\n').filter(f => /\.tsx?$/.test(f) && existsSync(f));
    it('the old pages and their data are not in the code', () => {
        expect(code.filter(f => /illustrative\.tsx$|mock-data/.test(f))).toEqual([]);
        for (const f of code) expect(readFileSync(f, 'utf8'), f).not.toMatch(/mock-data|MOCK prototype|Mock prototype/);
    });
    it('every place still has its page', () => {
        for (const p of ['', 'transactions/', 'reconciliation/', 'analytics/', 'forecasting/', 'anomalies/', 'reports/']) expect(readFileSync(`app/${p}page.tsx`, 'utf8'), p).toMatch(/<DemoGate view="/);
    });
});
