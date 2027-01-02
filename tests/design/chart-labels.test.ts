import { expect, it } from 'vitest';
import { labelStep } from '../../components/charts';

it('the names under a chart never touch: long ones are written less often, on a phone too', () => {
    const months = Array.from({ length: 18 }, () => 'Sept ’25'), short = months.map(() => '25-09');
    for (const width of [280, 330, 390, 760, 1200]) for (const labels of [months, short]) { const step = labelStep(labels, width, 34), room = width / labels.length * step; expect(room, `${width}`).toBeGreaterThanOrEqual(labels[0].length * 7.9 + 8 - 0.001); }
    expect(labelStep(months, 1300, 40)).toBe(1); expect(labelStep([], 300, 40)).toBe(1);
});
