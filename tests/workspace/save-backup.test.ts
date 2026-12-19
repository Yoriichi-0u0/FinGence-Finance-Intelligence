import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BackupResult } from '../../components/workspace/backup-result';
import { BACKUP_FORMAT } from '../../lib/workspace/backup-format';
import { takeBackup, type SavePicker } from '../../lib/workspace/save-backup';

/**
 * A browser can refuse, without a word, a file that a page saves by itself. The first real backup was lost that way: the
 * page said it was saved. Now the person says where first, and "saved" is only said after the file was read back.
 */
const whole = `${JSON.stringify({ backup: BACKUP_FORMAT, at: '2026-12-19T10:18:19.255Z' })}\n${JSON.stringify({ end: { members: 12, documents: 38 } })}\n`;
const answer = (body: BodyInit, status = 200) => new Response(body, { status, headers: { 'content-disposition': 'attachment; filename="fingence-backup-2026-12-19.ndjson"' } });
/** A disk with one file. `keeps`: what of the written bytes really ends up on it. */
function disk(keeps = (text: string) => text) {
    const log: string[] = []; let written = '', content: string | null = null;
    const pick: SavePicker = async options => {
        log.push(`asked where: ${options.suggestedName}`);
        return {
            name: 'my-backup.ndjson',
            createWritable: async () => new WritableStream<Uint8Array>({ write(chunk) { written += new TextDecoder().decode(chunk); }, close() { content = keeps(written); log.push('file closed'); }, abort() { log.push('file given up'); } }),
            getFile: async () => { log.push('file read back'); return new Blob([content ?? '']); },
        };
    };
    return { log, pick, content: () => content };
}

describe('with a browser that asks where to save', () => {
    it('asks first, writes the file, and says saved only after reading it back', async () => {
        const d = disk(), request = vi.fn(async () => { d.log.push('server asked'); return answer(whole); });
        expect(await takeBackup({ request, pick: d.pick })).toEqual({ state: 'SAVED', name: 'my-backup.ndjson', bytes: whole.length });
        expect(d.log).toEqual([expect.stringMatching(/^asked where: fingence-backup-\d{4}-\d\d-\d\d\.ndjson$/), 'server asked', 'file closed', 'file read back']);
        expect(d.content()).toBe(whole);
    });
    it('makes no backup when the person closes that question', async () => {
        const request = vi.fn(async () => answer(whole));
        expect(await takeBackup({ request, pick: async () => { throw new DOMException('closed', 'AbortError'); } })).toEqual({ state: 'CANCELLED' });
        expect(request).not.toHaveBeenCalled();
    });
    it('never says saved when the file on the disk is cut short, whatever arrived', async () => {
        const d = disk(text => text.slice(0, -20));
        expect(await takeBackup({ request: async () => answer(whole), pick: d.pick })).toMatchObject({ state: 'FAILED', why: expect.stringMatching(/not complete.*delete/i) });
    });
    it('never says saved when the server ends early or the connection breaks', async () => {
        const short = disk(), broken = disk();
        expect(await takeBackup({ request: async () => answer(whole.split('\n')[0] + '\n'), pick: short.pick })).toMatchObject({ state: 'FAILED' });
        const failing = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode(whole.slice(0, 30))); }, pull(c) { c.error(new TypeError('network error')); } });
        expect(await takeBackup({ request: async () => answer(failing), pick: broken.pick })).toMatchObject({ state: 'FAILED', why: expect.stringMatching(/connection/) });
        expect(broken.log).toContain('file given up');
    });
});

describe('with any other browser', () => {
    it('hands over a whole file for the person to save themselves, and saves nothing on its own', async () => {
        const made = await takeBackup({ request: async () => answer(whole), pick: undefined });
        expect(made).toMatchObject({ state: 'READY', name: 'fingence-backup-2026-12-19.ndjson', bytes: whole.length });
        expect(await (made as { file: Blob }).file.text()).toBe(whole);
    });
    it('does the same when the question cannot be shown', async () => {
        expect(await takeBackup({ request: async () => answer(whole), pick: async () => { throw new DOMException('not here', 'SecurityError'); } })).toMatchObject({ state: 'READY' });
    });
    it('hands over nothing that is not whole', async () => {
        expect(await takeBackup({ request: async () => answer('{"hello":1}\n'), pick: undefined })).toMatchObject({ state: 'FAILED' });
    });
});

it('says a refusal in plain words', async () => {
    for (const [code, says] of [['FORBIDDEN', /Superadmin/], ['SIGN_IN_REQUIRED', /sign in/i], ['WORKSPACE_UNAVAILABLE', /cannot be reached/]] as const)
        expect(await takeBackup({ request: async () => Response.json({ code }, { status: 403 }), pick: undefined }), code).toMatchObject({ state: 'FAILED', why: expect.stringMatching(says) });
});

it('names the empty file that the browser made when the server then refuses', async () => {
    const d = disk(), made = await takeBackup({ request: async () => Response.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401 }), pick: d.pick });
    expect(made).toMatchObject({ state: 'FAILED', why: expect.stringMatching(/sign in again.*my-backup\.ndjson.*delete it/i) });
});

describe('what the page says', () => {
    const html = (result: Parameters<typeof BackupResult>[0]['result']) => renderToStaticMarkup(createElement(BackupResult, { result }));
    it('names the file once it is saved', () => {
        expect(html({ state: 'SAVED', name: 'my-backup.ndjson', bytes: 9_252_775 })).toMatch(/Saved.*my-backup\.ndjson.*9\.3 MB.*read back/s);
    });
    it('gives a real link to save the file, and does not claim that it is saved', () => {
        const page = html({ state: 'READY', name: 'b.ndjson', bytes: 1_000, file: new Blob(['x']), url: 'blob:x' });
        expect(page).toMatch(/<a [^>]*download="b\.ndjson"/);
        expect(page).toMatch(/href="blob:x"/);
        expect(page).toContain('not saved yet');
    });
    it('is announced, and says nothing after a closed question', () => {
        expect(html({ state: 'FAILED', why: 'It broke.' })).toMatch(/role="alert"/);
        expect(html({ state: 'CANCELLED' })).toBe('');
    });
});
