import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
import { commentsNow, read, sayComment } from '../../components/comments/store';
import { offered } from '../../components/workspace/handling';
import { wordsFirst } from '../../lib/workspace/comments';

/** Comments when something goes wrong or arrives in another order. */
afterEach(() => vi.unstubAllGlobals());

describe('an item can be finished', () => {
    it('in the box for comments, and by a button of its own while no comment can be written', () => {
        expect(offered(['GIVE_BACK', 'DONE'], true)).toEqual(['GIVE_BACK']); expect(offered(['GIVE_BACK', 'DONE'], false)).toEqual(['GIVE_BACK', 'DONE']);
    });
    it('on a second try without keeping the same words twice', async () => {
        const first = wordsFirst(), keep = vi.fn(async () => true), finish = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValue(true);
        expect(await first.run('Paid.', keep, finish)).toBe(false); expect(await first.run('Paid.', keep, finish)).toBe(true); expect(keep).toHaveBeenCalledTimes(1); expect(finish).toHaveBeenCalledTimes(2);
        expect(await first.run('Paid.', keep, finish)).toBe(true); expect(keep).toHaveBeenCalledTimes(2);
    });
    it('and other words, or words that were not kept, are kept', async () => {
        const first = wordsFirst(), keep = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValue(true), never = vi.fn(async () => false);
        expect(await first.run('A', keep, never)).toBe(false); expect(never).not.toHaveBeenCalled(); await first.run('A', keep, never); await first.run('B', keep, never); first.forget(); await first.run('B', keep, never); expect(keep).toHaveBeenCalledTimes(4);
    });
});

describe('the list on screen', () => {
    const answer = (id: string) => Response.json({ comments: [{ id, record: 'bank|a', title: 'A', said: id, normal: false, by: null, mine: true, at: '2026-12-28T01:00:00Z', again: null }] });
    it('is not put back by an answer from before the last thing written', async () => {
        let late: (r: Response) => void = () => undefined; vi.stubGlobal('fetch', vi.fn((_: string, init?: RequestInit) => init?.method === 'POST' ? Promise.resolve(answer('new')) : new Promise<Response>(r => { late = r; })));
        const poll = read('DEMO-001'); expect(await sayComment('DEMO-001', { run: 'r', item: 'bank:a', said: 'new', normal: false })).toBeNull(); late(answer('old')); await poll;
        expect(commentsNow('DEMO-001')?.map(c => c.id)).toEqual(['new']);
        const next = read('DEMO-001'); late(answer('newer')); await next; expect(commentsNow('DEMO-001')?.map(c => c.id)).toEqual(['newer']);
    });
});
