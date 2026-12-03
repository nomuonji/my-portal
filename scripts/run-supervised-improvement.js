'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { supervise, pin, inspect } = require('../functions/improvementSupervisor');

function createPortalReader(endpoint, token, fetchImpl = fetch, signal) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/api/agent-ideas') throw Error('Use the trusted HTTPS My Portal /api/agent-ideas endpoint');
  if (!token) throw Error('MY_PORTAL_ID_TOKEN required (existing authorized Firebase user)');
  async function get(resource, params) {
    const target = new URL(url);
    target.searchParams.set('resource', resource);
    for (const [key, value] of Object.entries(params)) if (value != null) target.searchParams.set(key, String(value));
    const response = await fetchImpl(target, { headers: { Authorization: 'Bearer ' + token }, redirect: 'error', cache: 'no-store', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000) });
    if (!response.ok) throw Error('My Portal read failed: HTTP ' + response.status);
    return response.json();
  }
  return {
    readState: id => get('improvement', { id }),
    async readAttempts(id, sectionProblemId) {
      const items = [], seen = new Set();
      let cursor;
      for (let page = 0; page < 100; page++) {
        const data = await get('improvement_attempts', { id, sectionProblemId, beforeSequence: cursor });
        if (!Array.isArray(data.items)) throw Error('Attempt list missing');
        items.push(...data.items);
        if (data.nextBeforeSequence == null) return items;
        if (!Number.isInteger(data.nextBeforeSequence) || seen.has(data.nextBeforeSequence)) throw Error('Invalid attempt cursor');
        cursor = data.nextBeforeSequence; seen.add(cursor);
      }
      throw Error('Attempt history too large for this bounded reader');
    },
    verifyResolution: (id, problemId) => get('improvement_resolution_check', { id, problemId }),
  };
}

// The command is selected by the owner, never by an agent or an API response.
// It runs one authorized turn and returns a small JSON receipt on stdout.
// Worker logs may be written to stderr; this supervisor does not collect them.
// Unix only: terminate the process group on cancellation or timeout.
function runProcessTurn(command, args, request, signal, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(Error('owner_stop')); return; }
    const env = { ...process.env };
    delete env.MY_PORTAL_ID_TOKEN;
    const child = spawn(command, args, { shell: false, detached: true, env, stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '', failed, killTimer;
    function killGroup(sig) { if (child.pid) { try { process.kill(-child.pid, sig); } catch (e) { if (e.code !== 'ESRCH') failed = failed || 'worker_shutdown_uncertain'; } } }
    function stop(reason) {
      if (failed) return;
      failed = reason; killGroup('SIGTERM');
      killTimer = setTimeout(() => killGroup('SIGKILL'), 3000);
    }
    const abort = () => stop('owner_stop');
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => stop('worker_timeout'), timeoutMs);
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (out.length + chunk.length > 65536) { stop('worker_receipt_too_large'); return; }
      out += chunk;
    });
    child.on('error', () => { cleanup(); reject(Error('worker_spawn_failed')); });
    child.stdin.on('error', () => stop('worker_input_failed'));
    child.on('close', (code, sig) => {
      cleanup();
      if (failed) {
        // Never start another turn after timeout/cancellation/uncertain exit.
        // Keep the force-kill timer if necessary to terminate orphaned children.
        reject(Error(failed)); return;
      }
      clearTimeout(killTimer);
      // A worker must not detach an active descendant and report normal exit.
      if (child.pid) {
        try { process.kill(-child.pid, 0); stop('worker_descendant_still_running'); reject(Error(failed)); return; }
        catch (e) { if (e.code !== 'ESRCH') { reject(Error('worker_shutdown_uncertain')); return; } }
      }
      if (code !== 0 || sig) { reject(Error('worker_nonzero_exit')); return; }
      try { resolve(JSON.parse(out)); } catch { reject(Error('invalid_worker_receipt')); }
    });
    child.stdin.end(JSON.stringify(request) + '\n');
  });
}

async function main(argv) {
  const split = argv.indexOf('--');
  const options = split < 0 ? argv : argv.slice(0, split);
  const worker = split < 0 ? [] : argv.slice(split + 1);
  const config = {};
  for (let i = 0; i < options.length; i++) {
    const key = options[i];
    if (key === '--check') { config.check = true; continue; }
    if (!['--context', '--section', '--max-turns', '--timeout-ms', '--max-no-progress'].includes(key) || i+1 >= options.length || options[i+1].startsWith('--')) throw Error('Invalid argument: ' + key);
    config[key.slice(2)] = options[++i];
  }
  const contextId = config.context, sectionId = config.section;
  if (!contextId || !sectionId) throw Error('--context and --section required');
  const cancel = new AbortController();
  const onStop = () => cancel.abort();
  process.once('SIGINT', onStop); process.once('SIGTERM', onStop);
  const reader = createPortalReader(process.env.MY_PORTAL_API_URL, process.env.MY_PORTAL_ID_TOKEN, fetch, cancel.signal);
  if (config.check) {
    const state = await reader.readState(contextId);
    const result = inspect(state, pin(state, contextId, sectionId));
    console.log(JSON.stringify({ ...result, dryRun: true }));
    return result.decision === 'stop' ? 2 : 0;
  }
  const maxTurns = Number(config['max-turns']), timeoutMs = Number(config['timeout-ms']);
  const maxNoProgress = Number(config['max-no-progress'] ?? 2);
  if (!worker.length || !Number.isInteger(maxTurns) || maxTurns < 1 || maxTurns > 100 || !Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 3600000 || !Number.isInteger(maxNoProgress) || maxNoProgress < 1 || maxNoProgress > 5) throw Error('Explicit worker, max-turns (1-100), timeout-ms (1000-3600000), and valid max-no-progress required');
  if (process.platform === 'win32') throw Error('Run the supervisor in a Unix host such as WSL or an authorized Codespace');
  const lock = path.join(os.tmpdir(), 'my-portal-improvement-' + createHash('sha256').update(contextId).digest('hex') + '.lock');
  // Local mutual exclusion. A stale lock is never silently cleared; no distributed lease is claimed.
  const handle = fs.openSync(lock, 'wx', 0o600);
  fs.writeFileSync(handle, String(process.pid));
  let safeToUnlock = false;
  try {
    const result = await supervise({ contextId, sectionId, ...reader, maxTurns, maxNoProgress, signal: cancel.signal,
      runTurn: (request, signal) => runProcessTurn(worker[0], worker.slice(1), request, signal, timeoutMs),
      onEvent: e => console.error(JSON.stringify({type:e.type,turns:e.turns,decision:e.decision,reason:e.reason,unmet:e.unmet,revision:e.revision}))
    });
    // An uncertain child exit must be reconciled before another invocation.
    safeToUnlock = !cancel.signal.aborted && !result.reason.startsWith('runtime_or_read_error:worker_') && !result.reason.includes('owner_stop');
    console.log(JSON.stringify(result));
    return result.completed ? 0 : 2;
  } finally {
    fs.closeSync(handle);
    if (safeToUnlock) fs.unlinkSync(lock);
    process.removeListener('SIGINT', onStop); process.removeListener('SIGTERM', onStop);
  }
}
if (require.main === module) main(process.argv.slice(2)).then(code => { process.exitCode = code; }).catch(error => { console.error(String(error.message || error)); process.exitCode = 2; });
module.exports = { createPortalReader, runProcessTurn };
