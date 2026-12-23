import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool } from './close-pool';

const bin = process.env.FINGENCE_TEST_PG_BIN ?? '/opt/homebrew/opt/postgresql@18/bin';
// Freezing a server process needs POSIX signals.
const available = process.platform !== 'win32' && existsSync(join(bin, 'initdb')) && existsSync(join(bin, 'pg_ctl'));

describe.skipIf(!available)('closing a pool before its PostgreSQL server stops', () => {
    let folder: string, port: number, started = false;
    const control = (...args: string[]) => execFileSync(join(bin, 'pg_ctl'), ['-D', folder, ...args], { timeout: 30000, stdio: 'ignore', env: { ...process.env, LC_ALL: 'C' } });
    beforeAll(async () => {
        folder = mkdtempSync(join(tmpdir(), 'fingence-close-pool-'));
        execFileSync(join(bin, 'initdb'), ['-D', folder, '-U', 'postgres', '-A', 'trust', '--no-locale', '-E', 'UTF8'], { timeout: 30000, stdio: 'ignore' });
        const listener = createServer();
        await new Promise<void>(r => listener.listen(0, '127.0.0.1', r));
        port = (listener.address() as { port: number }).port;
        await new Promise<void>(r => listener.close(() => r()));
        control('-l', join(folder, 'log'), '-o', `-h 127.0.0.1 -p ${port}`, '-w', 'start');
        started = true;
    }, 60000);
    afterAll(() => {
        if (started) control('-m', 'fast', '-w', 'stop');
        if (folder?.startsWith(join(tmpdir(), 'fingence-close-pool-'))) rmSync(folder, { recursive: true });
    }, 30000);

    it('waits for every connection, even when the server is slow to read the goodbye', async () => {
        const pool = new Pool({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres', max: 3 });
        const errors: unknown[] = [];
        pool.on('error', error => errors.push((error as { code?: string }).code));
        const clients = await Promise.all([1, 2, 3].map(() => pool.connect()));
        const pids = await Promise.all(clients.map(async client => (await client.query<{ pid: number }>('SELECT pg_backend_pid() pid')).rows[0].pid));
        clients.forEach(client => client.release());
        // A busy machine delays these processes by chance; freezing them makes the delay certain.
        // The wake-up runs in its own process because stopping the server blocks this one.
        for (const pid of pids) process.kill(pid, 'SIGSTOP');
        spawn('/bin/sh', ['-c', `sleep 0.4; kill -CONT ${pids.join(' ')}`], { stdio: 'ignore', detached: true }).unref();

        await closePool(pool);
        control('-m', 'fast', '-w', 'stop');
        started = false;
        await new Promise(r => setTimeout(r, 50)); // Let anything the server sent on its way out arrive.

        expect(errors).toEqual([]);
    }, 30000);

    it('accepts a pool that was never created', async () => {
        await expect(closePool(undefined)).resolves.toBeUndefined();
    });
});
