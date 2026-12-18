// Local-only signed-in Finance chat. Claude answers where FINGENCE_CLAUDE_TASKS names `assistant`; Groq receives only a
// reviewed server-computed summary.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

if (process.env.VERCEL || process.env.NODE_ENV === 'production' || !process.versions.node.startsWith('24.')) throw Error('LOCAL_NODE_24_REQUIRED');
const claude = (process.env.FINGENCE_CLAUDE_TASKS ?? '').split(',').some(t => t.trim().toLowerCase() === 'assistant');
if (!claude && !process.env.GROQ_API_KEY4 || /[\r\n]/.test(process.env.GROQ_API_KEY4 ?? '')) throw Error('SET_GROQ_API_KEY4_IN_SESSION');

const env = {
    ...process.env,
    NODE_ENV: 'development',
    FINGENCE_AI_LOCAL: '1',
    FINGENCE_V2_I1_LOCAL: '1',
    FINGENCE_M2_LOCAL: '1',
    FINGENCE_M3_LOCAL: '1',
    FINGENCE_M4_LOCAL: '1',
    FINGENCE_M5_LOCAL: '1',
    FINGENCE_POC_LOCAL: '1',
    FINGENCE_POC_GROQ: '1',
    FINGENCE_OBSIDIAN_DEMO: '0',
    FINGENCE_OBSIDIAN_SYNTHETIC_ONLY: '0',
    FINGENCE_OBSIDIAN_VAULT_PATH: '',
    FINGENCE_AI_GATEWAY: '0',
};
for (const name of Object.keys(env)) {
    if (/OLLAMA|OPENAI|DISPATCH_AUTHORIZED|AUTHORIZATION_ID|GROQ_API_KEY2/.test(name)) delete env[name];
    if (/^(FINGENCE_AI_BUDGET_REST_URL|FINGENCE_AI_BUDGET_REST_TOKEN|UPSTASH_REDIS_REST_URL|UPSTASH_REDIS_REST_TOKEN|KV_REST_API_URL|KV_REST_API_TOKEN)$/.test(name)) delete env[name];
}
// Claude Code sets this address for itself; this server must reach Anthropic directly.
delete env.ANTHROPIC_BASE_URL;
const port = process.env.FINGENCE_POC_GROQ_PORT ?? '3191';
if (!/^\d{4,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535) throw Error('LOCAL_PORT_REQUIRED');
process.stdout.write(`Local Finance chat: ${claude ? 'Claude answers' : 'Groq answers'} (API keys hidden)\n`);
process.stdout.write('Uploads: read by the signed-in local server; Claude reads computed totals and counts; Groq only summaries you approve\n');
process.stdout.write('URL: http://127.0.0.1:' + port + '/chatbot\n');
process.stdout.write('Stop with Ctrl+C. Do not run alongside poc:dev because both use the same local database.\n');
const require = createRequire(import.meta.url);
// Webpack only where it is needed, for Windows junction errors: it cannot build the scan reader's Node imports.
const bundler = process.platform === 'win32' ? ['--webpack'] : [];
const child = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'dev', ...bundler, '--hostname', '127.0.0.1', '--port', port], { env, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', code => { process.exitCode = code ?? 1; });

