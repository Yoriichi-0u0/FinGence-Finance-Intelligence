import { vi } from 'vitest';
vi.mock('server-only', () => ({}));
export const AGENT_TOOL_NAMES = (await import('../../lib/server/agent/tools')).AGENT_TOOLS.map(t => t.name);
