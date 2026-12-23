import type { Pool } from 'pg';

/**
 * Ends a pool and waits until every connection has really closed.
 *
 * `pool.end()` resolves once it has said goodbye on each connection, not once the server has read it.
 * Stopping the server straight after can therefore kill a connection that is still open, and its
 * "terminating connection due to administrator command" (57P01) fails the run although every test passed.
 */
export async function closePool(pool: Pool | undefined): Promise<void> {
    if (!pool) return;
    let open = pool.totalCount;
    const closed = open === 0 ? Promise.resolve() : new Promise<void>(resolve => {
        // Emitted once per connection, after its socket has closed.
        pool.on('remove', () => { if (--open === 0) resolve(); });
    });
    await pool.end();
    await closed;
}
