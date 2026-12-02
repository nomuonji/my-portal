#!/usr/bin/env bash
set -euo pipefail
umask 077
# Read-only evidence: never clear or modify a failure guard here.
observe_guard() {
  python3 - "$1" <<'PY'
import datetime as dt
import re, stat, sys
from pathlib import Path
root=Path(sys.argv[1])
guard=root/'siwc-drain.guard'
try:
    info=guard.lstat()
except FileNotFoundError:
    print('SIWC GUARD STATE: absent')
except OSError:
    print('SIWC GUARD STATE: unclassified')
else:
    try:
        if not stat.S_ISREG(info.st_mode) or info.st_size>64:
            raise ValueError('not a small regular file')
        raw=guard.read_text(encoding='utf-8').strip()
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z',raw):
            raise ValueError('unexpected format')
        dt.datetime.fromisoformat(raw.replace('Z','+00:00'))
        print('SIWC GUARD STATE: present '+raw)
    except (OSError, UnicodeError, ValueError):
        print('SIWC GUARD STATE: unclassified')
print('SIWC JOURNAL STATE: '+('present' if any(root.glob('pending-*.enc')) else 'absent'))
PY
}
if [[ "${1:-}" == "--guard-observation-self-test" ]]; then
  fixture="$(mktemp -d)"
  trap 'rm -rf -- "$fixture"' EXIT
  [[ "$(observe_guard "$fixture")" == 
# Explicit, one-time owner-requested repair for the verified preparation-only incident.
# Never use recovery for provider errors, limits, or uncertain prior inference.
unset SIWC_REVIEWED_PREPARATION_TICKET
if [[ "$mode" == "recover-reviewed-prepare" ]]; then
  export SIWC_REVIEWED_PREPARATION_TICKET=owner-reviewed-prepare-46379138779
  mode=drain
fi
[[ "$mode" == "probe" || "$mode" == "drain" ]] || { echo "INVALID_MODE"; exit 1; }
export PATH="$PATH:/usr/local/bin"
root="$HOME/.local/share/my-portal-siwc"
# Non-interactive Codespaces SSH can omit provider environment variables.
# Recover only the identity fields from the provider's local metadata, never from
# the expected name passed by the caller. Do not source or log the full file.
verified_name="$(python3 - <<'PY'
import os,json,sys
from pathlib import Path
expected='super-duper-waddle-r6jpx4r676jcx6jx'
name=os.environ.get('CODESPACE_NAME','')
flag=os.environ.get('CODESPACES','')
if name and name!=expected or flag and flag!='true':
    sys.exit('Wrong execution environment: conflicting identity')
if not name or not flag:
    try:
        data=json.loads(Path('/workspaces/.codespaces/shared/environment-variables.json').read_text(encoding='utf-8'))
        stored=data.get('CODESPACE_NAME')
        stored_flag=data.get('CODESPACES')
    except (OSError,ValueError,TypeError,AttributeError):
        sys.exit('Wrong execution environment: provider metadata unavailable')
    if stored!=expected or stored_flag not in (None,'true',True):
        sys.exit('Wrong execution environment: provider metadata mismatch')
    name=stored
if name!=expected:
    sys.exit('Wrong execution environment: target mismatch')
print(name)
PY
)"
# The authenticated API/SSH target and provider identity have been checked.
# Normalize the missing variables for the already installed local worker.
export CODESPACE_NAME="$verified_name" CODESPACES=true
echo 'CODESPACE IDENTITY VERIFIED'
[[ -f "$root/runner.mjs" && -f "$root/session.enc" && -f "$root/host.enc" ]] || { echo "Runner/authentication not installed"; exit 1; }
exec 9>"$root/remote-controller.lock"
flock -n 9 || { echo "Another controller owns this worker"; exit 1; }
# Stop an old continuous polling worker gracefully, only the exact known runner.
# Do not touch arbitrary Node processes, or interrupt a running experiment.
python3 - "$root" <<'PY'
import os, signal, sys, time
from pathlib import Path
root = Path(sys.argv[1])
def runners():
    out = []
    for p in Path('/proc').iterdir():
        if not p.name.isdigit(): continue
        try:
            if p.stat().st_uid != os.getuid(): continue
            args = (p/'cmdline').read_bytes().decode(errors='replace').split('\0')
            if len(args) < 3 or Path(args[0]).name not in ('node','nodejs'): continue
            a = Path(args[1])
            if not a.is_absolute(): a = Path(os.readlink(p/'cwd'))/a
            if a.resolve() == (root/'runner.mjs').resolve(): out.append((int(p.name),args[2]))
        except (OSError, ValueError): pass
    return out
running = runners()
if any(mode != 'vm-serve' for _,mode in running):
    raise SystemExit('Existing non-serve runner active; refuse takeover')
for pid,_ in running:
    try: os.kill(pid,signal.SIGTERM)
    except ProcessLookupError: pass
until=time.monotonic()+90
while runners():
    if time.monotonic()>until: raise SystemExit('Existing runner did not exit safely; no takeover')
    time.sleep(1)
# The old runner uses an empty exclusive-create lock, not a PID lock.
# Only recover an orphan after confirming no matching runner process.
lock=root/'session.lock'
if any(root.glob('pending-*.enc')): raise SystemExit('Pending recovery journal exists; no automatic retry')
if lock.exists():
    lock.rename(root/('session.lock.orphan-'+str(time.time_ns())))
    print('Recovered orphan session lock')
PY
echo 'CONTROLLER READY: exclusive drain worker owns this Codespace'
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
if "mode==='vm-drain'" not in s:
    changes=[
    ("async function serve(session,model,dir,rl,portalKey,preapproved=false){\n  const portal=portalClient(portalKey);", "export async function serve(session,model,dir,rl,portalKey,preapproved=false,drain=false,portal=portalClient(portalKey),executeBatch=batch){"),
    ("if(!next){await new Promise(r=>setTimeout(r,10000));continue;}", "if(!next){if(drain){console.log('QUEUE DRAINED: no queued requests; exiting worker.');return;}await new Promise(r=>setTimeout(r,10000));continue;}"),
    ("const result=await batch(session,model,dir,rl,portalKey,job);", "const result=await executeBatch(session,model,dir,rl,portalKey,job);"),
    ("console.error('Remote request failed:',next.id,message);break;", "console.error('Remote request failed:',next.id,message);if(drain)throw new SafeError(message);break;"),
    ("    // Check actual catalog and account authorization before accepting work.\n    const models=await catalog(session);", "    // Drain mode makes no provider calls until an actual queued execution.\n    if(mode==='vm-drain'){await serve(session,payload.model,dir,null,payload.portalKey,true,true);return;}\n    // Check actual catalog and account authorization before accepting work.\n    const models=await catalog(session);"),
    ("['vm-init','vm-import','vm-serve','vm-revoke']", "['vm-init','vm-import','vm-serve','vm-drain','vm-revoke']")
    ]
    for old,new in changes:
        if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
        s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-drain-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as f:f.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-drain-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as f:f.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    print('OPTIMIZED: vm-drain installed; authentication unchanged')
else:
    subprocess.run(['node','--check',str(p)],check=True)
    print('OPTIMIZED: vm-drain already installed')
PY
# Bounded SIWC waves v2. Patch the known installed drain runner, not credentials.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_BOUNDED_WAVES_V2'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
        s=s.replace(old,new)
    replace("async function generate(session,model,system,user){\n  await ensureSession(session);",
            "async function generate(session,model,system,user,ready=false){\n  if(!ready)await ensureSession(session);")
    replace("async function batch(session,model,dir,rl,portalKey,job=null){", """// SIWC_BOUNDED_WAVES_V2
// One account, one VM, one model. Never discover or probe provider limits.
// A wave contains at most two independent arms. Refresh once before the wave;
// wait for every in-flight response, preserving successful siblings on failure.
export async function executeWave(session,wave,execute,refresh=ensureSession){
  if(!Array.isArray(wave)||wave.length<1||wave.length>2)fail('Invalid bounded wave');
  await refresh(session);
  return Promise.allSettled(wave.map(x=>Promise.resolve().then(()=>execute(x))));
}
async function batch(session,model,dir,rl,portalKey,job=null){""")
    replace("  for(const a of planRows){\n    if(job&&result.completed>=job.maxArms)break;", """  const width=job&&session.persist?2:1;
  let cursor=0;
  while(cursor<planRows.length&&(!job||result.completed<job.maxArms)){
    const wave=[];
    while(cursor<planRows.length&&wave.length<width&&(!job||result.completed+wave.length<job.maxArms)){
    const a=planRows[cursor++];""")
    replace("    if(runs.unharvested+old>=48)fail('Existing unharvested inventory cap reached');",
            "    if(runs.unharvested+old+wave.length>=48){if(wave.length){cursor--;break;}fail('Existing unharvested inventory cap reached');}")
    replace("    // Do not run again automatically if provider fails; the existing lease expires normally.\n    const generated=await generate(session,model,prepared.executionInput.system,prepared.executionInput.user);",
            """    wave.push({a,prepared});
    }
    if(!wave.length)continue;
    const outcomes=await executeWave(session,wave,async ({a,prepared})=>{
    const generated=await generate(session,model,prepared.executionInput.system,prepared.executionInput.user,true);""")
    replace("    const saved=await portal('submarine_execution_record',receipt);",
            """    return {a,prepared,generated,receipt,journal};
    });
    let firstFailure=null;
    // Journal successful inference before writing the ledger. Every success is
    // saved even if its sibling failed. No new wave after any failure.
    for(const outcome of outcomes){
    if(outcome.status==='rejected'){firstFailure??=outcome.reason;continue;}
    const {a,prepared,generated,receipt,journal}=outcome.value;
    const saved=await portal('submarine_execution_record',receipt);""")
    replace("  }\n  return result;\n}\n\n// Only owner-authorized", "    }\n    if(firstFailure)throw firstFailure;\n  }\n  return result;\n}\n\n// Only owner-authorized")
    replace("    // Drain mode makes no provider calls until an actual queued execution.\n    if(mode==='vm-drain'){await serve(session,payload.model,dir,null,payload.portalKey,true,true);return;}",
            """    // A durable fail-closed guard survives VM stop, timeout, and process death.
    // Only the owner may clear it after reviewing the recorded failure/usage.
    const guard=join(dir,'siwc-drain.guard');
    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');
    if(mode==='vm-drain'){
      writeFileSync(guard,new Date().toISOString(),{flag:'wx',mode:0o600});
      await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      unlinkSync(guard);
      return;
    }""")
    replace("    if(e.type==='response.failed'||e.type==='response.incomplete'||e.type==='error')fail('Response not completed; no retry');",
            """    if(e.type==='response.failed'||e.type==='response.incomplete'||e.type==='error'){
      const code=e.response?.error?.code??e.error?.code??e.code;
      const known=['subscription_sharing_usage_limit_exceeded','subscription_sharing_usage_unavailable','subscription_sharing_user_not_eligible','subscription_sharing_unsupported_capability','subscription_sharing_invalid_user','chatpass_v2_scope_not_authorized','chatpass_v2_invalid_authorization_context','subscription_sharing_route_not_supported','subscription_sharing_user_unavailable'];
      fail('Response not completed; '+(known.includes(code)?code+'; ':'')+'no retry');
    }""")
    # A rejected stream or HTTP status is terminal for this drain; guard persists.
    fd,tmp=tempfile.mkstemp(prefix='runner-waves-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        # Exercise the actual imported code without provider, credentials or portal.
        test=r"""
import assert from 'node:assert/strict';
const {executeWave,parseResponseStream}=await import(process.argv[1]);
let refreshes=0,active=0,peak=0;
const refresh=async()=>{refreshes++};
const execute=async n=>{assert.equal(refreshes,1);active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,10));active--;if(n===2)throw Error('simulated 429');return n};
const r=await executeWave({},[1,2],execute,refresh);
assert.equal(peak,2);assert.equal(active,0);assert.equal(refreshes,1);
assert.equal(r[0].status,'fulfilled');assert.equal(r[0].value,1);assert.equal(r[1].status,'rejected');
await assert.rejects(executeWave({},[1,2,3],()=>assert.fail('excess wave'),()=>assert.fail('refresh')));
await assert.rejects(executeWave({},[1],()=>assert.fail('generate after failed refresh'),async()=>{throw Error('refresh failed')}));
const enc=new TextEncoder();
async function* failure(){yield enc.encode('data: '+JSON.stringify({type:'response.failed',response:{error:{code:'subscription_sharing_usage_limit_exceeded'}}})+'\n\n')}
await assert.rejects(parseResponseStream(failure()),/subscription_sharing_usage_limit_exceeded/);
console.log('BOUNDED_WAVES_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-waves-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    print('OPTIMIZED: bounded two-arm waves and durable failure guard installed')
else:
    subprocess.run(['node','--check',str(p)],check=True)
    print('OPTIMIZED: bounded waves already installed')
PY
# The deployed My Portal API has a single active lease per submarine.
# Two pre-reservations fail before inference; keep one lease per wave until
# a separately verified backend concurrency contract exists. This migration
# also updates runners that already installed BOUNDED_WAVES_V2.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old='  const width=job&&session.persist?2:1;'
new='  const width=1; // SIWC_SINGLE_PORTAL_LEASE_V3'
if s.count(new)==1 and s.count(old)==0:
    subprocess.run(['node','--check',str(p)],check=True)
elif s.count(old)==1 and s.count(new)==0:
    s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-single-lease-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-single-lease-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    raise SystemExit('Runner version differs; no changes made')
print('OPTIMIZED: single active Portal lease; drain remains batched; failure guard unchanged')
PY
# Recover only the exact incident reviewed by the owner. Server must first
# verify and abandon that stopped preparation reservation. Archive, do not
# delete, the matching local guard; every other guard remains fail-closed.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old="    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');"
marker="// SIWC_OWNER_REVIEWED_PREPARATION_V4"
new="""    // SIWC_OWNER_REVIEWED_PREPARATION_V4
    if(process.env.SIWC_REVIEWED_PREPARATION_TICKET){
      if(mode!=='vm-drain'||process.env.SIWC_REVIEWED_PREPARATION_TICKET!=='owner-reviewed-prepare-46379138779'||!existsSync(guard))fail('SIWC PAUSED: recovery ticket or guard mismatch');
      const fs=await import('node:fs/promises');
      const info=await fs.lstat(guard);
      if(!info.isFile()||info.isSymbolicLink())fail('SIWC PAUSED: recovery guard is not a regular file');
      const stamp=Date.parse((await fs.readFile(guard,'utf8')).trim());
      if(!Number.isFinite(stamp)||stamp<Date.parse('2026-11-30T08:08:44Z')||stamp>Date.parse('2026-11-30T08:09:46Z'))fail('SIWC PAUSED: guard is not the reviewed incident');
      const archive=guard+'.reviewed-46379138779';
      if(existsSync(archive))fail('SIWC PAUSED: recovery ticket already consumed');
      const recover=await portalClient(payload.portalKey)('submarine_execution_abandon_stopped_preparation',{
        runId:'3ab9caa4a75960c118d361870f9587f72b07d72d9a464306ef4f4e6bcb219cbb',
        queueId:'5Hi5ciSr90JRhODCE4Zg',
        requestKey:'siwc-local-v1-0b9e609751a24869f1f35f367a8cd41915957e08',
        shutdownReceipt:'https://github.com/nomuonji/my-portal/actions/runs/46379138779',
        workerShutdownVerified:true,confirm:true
      });
      const recovered=recover?.structuredContent??recover;
      if(recovered?.run?.id!=='3ab9caa4a75960c118d361870f9587f72b07d72d9a464306ef4f4e6bcb219cbb'||recovered.run.status!=='abandoned')fail('SIWC PAUSED: server recovery not verified');
      await fs.rename(guard,archive);
      console.log('OWNER REVIEWED PREPARATION RECOVERY VERIFIED');
    }
    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');"""
if marker not in s:
    if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
    s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-reviewed-recovery-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-reviewed-recovery-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    subprocess.run(['node','--check',str(p)],check=True)
PY
# Keep the server's exact request-key reservation as the authority for replay.
# The list API reports aggregate inventory counts independently of its 100-row
# presentation window. Never infer that a key is new from its absence in that window.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, re, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_EXACT_RESERVATION_V5'
if marker not in s:
    # Only remove the known total-count vs returned-window refusal. Fail closed
    # on an unexpected runner version, rather than editing an arbitrary check.
    pattern=r"""(?m)^([ \t]*)if\s*\(([^\n]+)\)\s*(?:\{\s*)?fail\(['"]Execution ledger exceeds readable range; stop to avoid duplicate requests['"]\);?\s*(?:\})?[ \t]*$"""
    matches=list(re.finditer(pattern,s))
    if len(matches)!=1 or 'runs' not in matches[0].group(2) or 'count' not in matches[0].group(2):
        raise SystemExit('Runner version differs; ledger range guard not recognized')
    if s.count('    wave.push({a,prepared});')!=1 or 'submarine_execution_prepare' not in s or 'runs.unharvested+old+wave.length>=48' not in s or 'const width=1; // SIWC_SINGLE_PORTAL_LEASE_V3' not in s:
        raise SystemExit('Runner version differs; reservation/inventory anchors missing')
    m=matches[0]
    s=s[:m.start()]+m.group(1)+'validateLedgerSummary(runs);'+s[m.end():]
    anchor='    wave.push({a,prepared});'
    s=s.replace(anchor,'    assertFreshReservation(prepared);\n'+anchor,1)
    helper="""// SIWC_EXACT_RESERVATION_V5
// The server atomically reserves by stable requestKey; old replay receipts
// never authorize a new inference, even if outside the visible list window.
export function validateLedgerSummary(runs){
  if(!runs||!Array.isArray(runs.items)||!Number.isSafeInteger(runs.count)||!Number.isSafeInteger(runs.unharvested)||runs.count<runs.items.length||runs.unharvested<0||runs.unharvested>runs.count)fail('Invalid execution ledger summary; stop');
}
export function assertFreshReservation(prepared){
  if(!prepared||prepared.replayed===true||typeof prepared.runId!=='string'||!prepared.runId||typeof prepared.leaseToken!=='string'||!prepared.leaseToken||typeof prepared.executionInput?.system!=='string'||typeof prepared.executionInput?.user!=='string')fail('No fresh execution reservation; stop without inference');
}
"""
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    if s.count(anchor)!=1: raise SystemExit('Runner version differs; batch anchor missing')
    s=s.replace(anchor,helper+anchor,1)
    fd,tmp=tempfile.mkstemp(prefix='runner-ledger-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {validateLedgerSummary,assertFreshReservation}=await import(process.argv[1]);
const sample=Array.from({length:100},(_,i)=>({id:'recent-'+i}));
for(const count of [100,101,10000])assert.doesNotThrow(()=>validateLedgerSummary({items:sample,count,unharvested:0}));
assert.throws(()=>validateLedgerSummary({items:sample,count:99,unharvested:0}),/Invalid execution ledger summary/);
assert.throws(()=>validateLedgerSummary({items:sample,count:101,unharvested:undefined}),/Invalid execution ledger summary/);
assert.throws(()=>validateLedgerSummary({items:sample,count:101,unharvested:102}),/Invalid execution ledger summary/);
const fresh={runId:'new-id',leaseToken:'mock-token',executionInput:{system:'mock',user:'mock'}};
assert.doesNotThrow(()=>assertFreshReservation(fresh));
for(const receipt of [{replayed:true,run:{id:'old-outside-window',status:'completed'}},{...fresh,replayed:true},{runId:'missing-lease'},null])assert.throws(()=>assertFreshReservation(receipt),/No fresh execution reservation/);
console.log('LEDGER_RANGE_REGRESSION_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-ledger-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count('validateLedgerSummary(runs);')!=1 or s.count('assertFreshReservation(prepared);')!=1 or 'Execution ledger exceeds readable range; stop to avoid duplicate requests' in s:raise SystemExit('Runner version differs; ledger repair invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: exact reservation authority; ledger display window independent')
PY
# V6: owner authorized automatic recovery only for locally proven input rejection.
# Keep durable guard for provider, authorization, prepare/record, timeout, and uncertain errors.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, re, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_LOCAL_INPUT_RECOVERY_V6'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; local input recovery anchor not unique')
        s=s.replace(old,new,1)
    # Only locally thrown validation errors are eligible. Do not classify remote
    # errors by their message, or infer safety from a failed queue alone.
    for msg in ('Invalid immutable arm','Invalid public source packet'):
        pattern=r"""fail\((['"])"""+re.escape(msg)+r"""\1\)"""
        matches=list(re.finditer(pattern,s))
        if len(matches)!=1: raise SystemExit('Runner version differs; local validation site not unique')
        m=matches[0]
        s=s[:m.start()]+'rejectLocalInput('+repr(msg)+')'+s[m.end():]
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    helper="""// SIWC_LOCAL_INPUT_RECOVERY_V6
class LocalInputRejection extends Error {}
function rejectLocalInput(message){throw new LocalInputRejection(message);}
let localBeforeReservation=false;
let localBatchRejection=null;
let localTerminalRejection=null;
export function localInputRejectionEligible(error,beforeReservation){
  return beforeReservation===true&&error instanceof LocalInputRejection&&['Invalid immutable arm','Invalid public source packet'].includes(error.message);
}
export async function archiveLocalInputRejection(dir,guard,error,verifiedTerminal){
  if(!verifiedTerminal||error!==verifiedTerminal)return false;
  const fs=await import('node:fs/promises');
  if((await fs.readdir(dir)).some(n=>/^pending-.*[.]enc$/.test(n)))return false;
  const info=await fs.lstat(guard);
  if(!info.isFile()||info.isSymbolicLink())return false;
  const archive=guard+'.input-rejected-'+Date.now();
  if(existsSync(archive))return false;
  await fs.rename(guard,archive);
  return true;
}
"""
    replace(anchor,helper+anchor+'\n  localBeforeReservation=true;')
    # The only Portal reservation call is the point of no automatic recovery,
    # even if the call later fails before a response/lease is received.
    pattern=r"""(?m)^([ \t]*)([^\n]*await\s+portal\(\s*['"]submarine_execution_prepare['"][^\n]*)$"""
    matches=list(re.finditer(pattern,s))
    if len(matches)!=1: raise SystemExit('Runner version differs; exact reservation call not recognized')
    m=matches[0]
    start=s.index(anchor)
    if m.start()<start or 'await generate(' in s[start:m.start()] or 'await ensureSession(' in s[start:m.start()]:
        raise SystemExit('Runner version differs; pre-inference boundary not verified')
    s=s[:m.start()]+m.group(1)+'localBeforeReservation=false;\n'+m.group(0)+s[m.end():]
    replace('const result=await executeBatch(session,model,dir,rl,portalKey,job);',"""localBeforeReservation=false;localBatchRejection=null;localTerminalRejection=null;
      let result;
      try{result=await executeBatch(session,model,dir,rl,portalKey,job);}
      catch(error){if(localInputRejectionEligible(error,localBeforeReservation))localBatchRejection=error;throw error;}""")
    replace('if(drain)throw new SafeError(message);break;',"""if(drain){
        const terminal=new SafeError(message);
        if(localBatchRejection&&message===localBatchRejection.message&&localBeforeReservation){
          // Failed queue must be durably recorded and match the exact rejection.
          // Any read error or conflicting state leaves the guard intact.
          const reply=await portal('output_get',{id:next.id,includeVersions:false,includeFeedback:false});
          const item=(reply?.structuredContent??reply)?.item;
          const meta=item?.metadata;
          if(item?.id===next.id&&item?.type==='siwc_skill_execution_request'&&meta?.protocol==='my-portal-siwc-v1'&&meta?.submarineId==='viral-post'&&meta?.worker==='siwc-local-v1'&&meta?.state==='failed'&&meta?.error===message)localTerminalRejection=terminal;
        }
        localBeforeReservation=false;localBatchRejection=null;
        throw terminal;
      }break;""")
    replace("""      await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      unlinkSync(guard);""","""      try{
        await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      }catch(error){
        if(await archiveLocalInputRejection(dir,guard,error,localTerminalRejection))console.log('AUTO RECOVERED PRE-INFERENCE INPUT REJECTION');
        throw error;
      }
      unlinkSync(guard);""")
    fd,tmp=tempfile.mkstemp(prefix='runner-input-recovery-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        # Exercise actual imported guard archive with real filesystem state.
        # Verify unknown errors, and unresolved journals, cannot clear a guard.
        test=r"""
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const {archiveLocalInputRejection,localInputRejectionEligible}=await import(process.argv[1]);
const d=await fs.mkdtemp(path.join(os.tmpdir(),'siwc-recovery-test-'));
try{
  const g=path.join(d,'siwc-drain.guard'),e=new Error('Invalid public source packet');
  await fs.writeFile(g,'guard');
  assert.equal(localInputRejectionEligible(e,true),false);
  assert.equal(await archiveLocalInputRejection(d,g,e,null),false);
  assert.equal(await archiveLocalInputRejection(d,g,e,new Error(e.message)),false);
  assert.equal(await fs.readFile(g,'utf8'),'guard');
  await fs.writeFile(path.join(d,'pending-test.enc'),'pending');
  assert.equal(await archiveLocalInputRejection(d,g,e,e),false);
  assert.equal(await fs.readFile(g,'utf8'),'guard');
  await fs.unlink(path.join(d,'pending-test.enc'));
  assert.equal(await archiveLocalInputRejection(d,g,e,e),true);
  await assert.rejects(fs.stat(g),{code:'ENOENT'});
  const a=(await fs.readdir(d)).filter(n=>n.startsWith('siwc-drain.guard.input-rejected-'));
  assert.equal(a.length,1);
  assert.equal(await fs.readFile(path.join(d,a[0]),'utf8'),'guard');
}finally{await fs.rm(d,{recursive:true,force:true});}
console.log('LOCAL_INPUT_RECOVERY_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-input-recovery-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count('localBeforeReservation=false;\n')<1 or s.count('AUTO RECOVERED PRE-INFERENCE INPUT REJECTION')!=1 or s.count('localTerminalRejection=terminal')!=1:
        raise SystemExit('Runner version differs; local input recovery invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: local pre-inference input rejection recovery installed')
PY
# Preserve the runner's SafeError sanitization while distinguishing local
# validator exceptions by identity, never by an untrusted error message.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old="""class LocalInputRejection extends Error {}
function rejectLocalInput(message){throw new LocalInputRejection(message);}"""
new="""// SIWC_LOCAL_INPUT_IDENTITY_V6_1
const localInputRejectionIdentities=new WeakSet();
export function rejectLocalInput(message){
  const error=new SafeError(message);
  localInputRejectionIdentities.add(error);
  throw error;
}"""
old_pred="error instanceof LocalInputRejection"
new_pred="localInputRejectionIdentities.has(error)"
if 'SIWC_LOCAL_INPUT_IDENTITY_V6_1' not in s:
    if s.count(old)!=1 or s.count(old_pred)!=1: raise SystemExit('Runner version differs; local input identity anchors not unique')
    s=s.replace(old,new,1).replace(old_pred,new_pred,1)
    fd,tmp=tempfile.mkstemp(prefix='runner-local-identity-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {rejectLocalInput,localInputRejectionEligible}=await import(process.argv[1]);
for(const message of ['Invalid immutable arm','Invalid public source packet']){
  let e;
  try{rejectLocalInput(message)}catch(err){e=err}
  assert.equal(e.message,message);
  assert.equal(localInputRejectionEligible(e,true),true);
  assert.equal(localInputRejectionEligible(e,false),false);
  assert.equal(localInputRejectionEligible(new Error(message),true),false);
}
let unexpected;
try{rejectLocalInput('HTTP 429')}catch(err){unexpected=err}
assert.equal(localInputRejectionEligible(unexpected,true),false);
console.log('LOCAL_INPUT_IDENTITY_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-local-identity-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count(new)!=1 or s.count(new_pred)!=1: raise SystemExit('Runner version differs; local input identity invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: local input errors retain SafeError identity')
PY
# V7: connect the already deployed frozen-Pack stage compiler to the SIWC worker.
# Preserve the existing provider, single reservation, guard, journal and queue caps.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_STAGE_HANDOFF_V7'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; stage handoff anchor not unique')
        s=s.replace(old,new,1)
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    helper="""// SIWC_STAGE_HANDOFF_V7
// The plan, not a generated artifact, defines the workflow. References are
// exact immutable receipts; never paraphrase or silently fall back to full Pack.
const scopeEqual=(a,b)=>Boolean(a&&b&&a.packId===b.packId&&a.stage===b.stage);
export function validateStagedPlan(plan,job){
  const staged=plan.arms.some(a=>a.stageScope!==undefined||a.handoffLanes!==undefined);
  if(!staged)return;
  const bad=()=>rejectLocalInput('Invalid immutable arm');
  if(!job||!Number.isInteger(job.maxArms)||job.maxArms<plan.arms.length)bad();
  const prior=new Map();
  const slug=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(x)&&x.length<=90;
  for(const a of plan.arms){
    if(!slug(a.lane)||prior.has(a.lane))bad();
    if(a.stageScope!==undefined){
      const p=a.stageScope;
      if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='packId,stage'||!slug(p.packId)||!slug(p.stage)||p.stage.length>80)bad();
      const parents=a.handoffLanes??[];
      if(!Array.isArray(parents)||parents.length>4||new Set(parents).size!==parents.length)bad();
      for(const lane of parents){
        const prev=prior.get(lane);
        if(!prev?.stageScope||prev.versionId!==a.versionId)bad();
        const nextSources=new Set(plan.sources[a.lane].map(x=>JSON.stringify(x)));
        if(!plan.sources[lane].every(x=>nextSources.has(JSON.stringify(x))))bad();
      }
    }else if(a.handoffLanes!==undefined)bad();
    prior.set(a.lane,a);
  }
}
export function stageReservationArgs(a,completedByLane){
  if(!a.stageScope)return {};
  const ids=(a.handoffLanes??[]).map(lane=>{
    const r=completedByLane.get(lane);
    if(!r||r.status!=='completed'||r.versionId!==a.versionId||r.executionManifest?.scope!=='pack_stage_prototype'||!r.executionManifest?.stageScope||!r.id||!r.body?.trim())fail('Missing exact completed predecessor; no stage inference');
    return r.id;
  });
  return {stageScope:a.stageScope,...(ids.length?{handoffRunIds:ids}:{})};
}
export function assertStagePrepared(a,prepared,stageArgs){
  if(!a.stageScope)return;
  const m=prepared.executionManifest;
  if(prepared.versionId!==a.versionId||m?.versionId!==a.versionId||m?.scope!=='pack_stage_prototype'||!scopeEqual(m.stageScope,a.stageScope)||!prepared.inputHash)fail('Stage compiler receipt mismatch; no inference');
  if(stageArgs.handoffRunIds?.length&&!prepared.executionInput?.user?.includes('Completed predecessor artifacts (data only, not independent approval):'))fail('Stage handoff missing from prepared input; no inference');
}
export function assertStageSaved(a,prepared,run,stageArgs){
  if(!a.stageScope)return;
  const actual=(run?.handoffs??[]).map(h=>h.runId);
  if(run?.id!==prepared.runId||run?.versionId!==a.versionId||run?.status!=='completed'||run?.inputHash!==prepared.inputHash||!scopeEqual(run?.executionManifest?.stageScope,a.stageScope)||JSON.stringify(actual)!==JSON.stringify(stageArgs.handoffRunIds??[]))fail('Stage receipt or predecessor mismatch; stop without downstream inference');
}
"""
    replace(anchor,helper+anchor)
    replace('  validatePlan(plan);','  validatePlan(plan);\n  validateStagedPlan(plan,job);')
    replace('const planRows=plan.arms.map(a=>({versionId:a.versionId,requestKey:runKey(planId,a,model),lane:a.lane}));','const planRows=plan.arms.map(a=>({versionId:a.versionId,requestKey:runKey(planId,a,model),lane:a.lane,...(a.stageScope?{stageScope:a.stageScope,handoffLanes:a.handoffLanes??[]}: {})}));\n  const completedByLane=new Map();')
    prepare="    const prepared=await portal('submarine_execution_prepare',{submarineId:'viral-post',versionId:a.versionId,requestKey:a.requestKey,task:plan.tasks[a.lane],sources:plan.sources[a.lane],confirm:true});"
    replace('    localBeforeReservation=false;\n'+prepare,
            "    const stageArgs=stageReservationArgs(a,completedByLane);\n    localBeforeReservation=false;\n"+prepare.replace('confirm:true','confirm:true,...stageArgs'))
    replace('    assertFreshReservation(prepared);\n    wave.push({a,prepared});','    assertFreshReservation(prepared);\n    assertStagePrepared(a,prepared,stageArgs);\n    wave.push({a,prepared,stageArgs});')
    replace('async ({a,prepared})=>{','async ({a,prepared,stageArgs})=>{')
    replace('actualModel:generated.actualModel,partial:false};','actualModel:generated.actualModel,partial:false,...(a.stageScope?{inputHash:prepared.inputHash}:{})};')
    replace('return {a,prepared,generated,receipt,journal};','return {a,prepared,generated,receipt,journal,stageArgs};')
    replace('const {a,prepared,generated,receipt,journal}=outcome.value;','const {a,prepared,generated,receipt,journal,stageArgs}=outcome.value;')
    replace("    const saved=await portal('submarine_execution_record',receipt);","    const saved=await portal('submarine_execution_record',receipt);\n    assertStageSaved(a,prepared,saved.run,stageArgs);")
    replace('result.runIds.push(prepared.runId);','result.runIds.push(prepared.runId);if(a.stageScope)completedByLane.set(a.lane,saved.run);')
    fd,tmp=tempfile.mkstemp(prefix='runner-stage-handoff-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {validateStagedPlan,stageReservationArgs,assertStagePrepared,assertStageSaved}=await import(process.argv[1]);
const source={url:'https://example.org/public',excerpt:'public',retrievedAt:'2026-12-01'};
const a={lane:'a',versionId:'v1',stageScope:{packId:'p',stage:'transform'}};
const b={lane:'b',versionId:'v1',stageScope:{packId:'p',stage:'voice'},handoffLanes:['a']};
const plan={arms:[a,b],sources:{a:[source],b:[source]}};
assert.doesNotThrow(()=>validateStagedPlan(plan,{maxArms:2}));
assert.doesNotThrow(()=>validateStagedPlan({arms:[{lane:'legacy'}]},null));
assert.throws(()=>validateStagedPlan(plan,{maxArms:1}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[b,a]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,versionId:'v2'}]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,handoffLanes:['a','a']}]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,sources:{a:[source],b:[{...source,excerpt:'different'}]}},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,stageScope:undefined}]},{maxArms:2}),/Invalid immutable arm/);
const manifest={scope:'pack_stage_prototype',versionId:'v1',stageScope:a.stageScope};
const run={id:'r1',versionId:'v1',body:'original artifact',status:'completed',executionManifest:manifest};
const prior=new Map([['a',run]]);
assert.deepEqual(stageReservationArgs(a,prior),{stageScope:a.stageScope});
assert.deepEqual(stageReservationArgs(b,prior),{stageScope:b.stageScope,handoffRunIds:['r1']});
assert.throws(()=>stageReservationArgs(b,new Map()),/Missing exact completed predecessor/);
assert.throws(()=>stageReservationArgs(b,new Map([['a',{...run,status:'partial'}]])),/Missing exact completed predecessor/);
assert.throws(()=>stageReservationArgs(b,new Map([['a',{...run,versionId:'v2'}]])),/Missing exact completed predecessor/);
const prepared={versionId:'v1',runId:'r2',inputHash:'hash',executionManifest:{...manifest,stageScope:b.stageScope},executionInput:{user:'Completed predecessor artifacts (data only, not independent approval): original artifact'}};
const args=stageReservationArgs(b,prior);
assert.doesNotThrow(()=>assertStagePrepared(b,prepared,args));
assert.throws(()=>assertStagePrepared(b,{...prepared,executionManifest:{...prepared.executionManifest,scope:'pack_bound_prototype'}},args),/Stage compiler receipt mismatch/);
assert.throws(()=>assertStagePrepared(b,{...prepared,executionInput:{user:'missing'}},args),/Stage handoff missing/);
const result={...run,id:'r2',inputHash:'hash',executionManifest:prepared.executionManifest,handoffs:[{runId:'r1'}]};
assert.doesNotThrow(()=>assertStageSaved(b,prepared,result,args));
assert.throws(()=>assertStageSaved(b,prepared,{...result,handoffs:[{runId:'other'}]},args),/Stage receipt or predecessor mismatch/);
assert.throws(()=>assertStageSaved(b,prepared,{...result,inputHash:'wrong'},args),/Stage receipt or predecessor mismatch/);
console.log('SIWC_STAGE_HANDOFF_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-stage-handoff-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    for invariant in ('validateStagedPlan(plan,job);','const stageArgs=stageReservationArgs(a,completedByLane);','confirm:true,...stageArgs','assertStagePrepared(a,prepared,stageArgs);','assertStageSaved(a,prepared,saved.run,stageArgs);','completedByLane.set(a.lane,saved.run)'):
        if s.count(invariant)!=1:raise SystemExit('Runner version differs; stage handoff invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('SIWC_STAGE_HANDOFF_INSTALLED')
PY

# One-time owner-requested repair of the verified non-provider ledger failure.
# Review receipt: Actions 46397183447 shutdown step succeeded; queue
# cuUUgpkxelrgqtMZc1cL failed on the known ledger check; five completed
# executions harvested, no running reservation or pending journal observed.
# Do NOT retry the failed queue. Archive only this exact incident guard, during
# a no-inference probe, after the compatible patch and mock checks succeeded.
if [[ "$mode" == "probe" ]]; then
python3 - "$root" <<'PY'
from pathlib import Path
from datetime import datetime, timezone
import sys, stat
root=Path(sys.argv[1])
guard=root/'siwc-drain.guard'
archive=root/'siwc-drain.guard.reviewed-ledger-46397183447'
if guard.exists() or guard.is_symlink():
    if not stat.S_ISREG(guard.lstat().st_mode) or guard.is_symlink():
        raise SystemExit('SIWC PAUSED: unexpected guard type')
    stamp=datetime.fromisoformat(guard.read_text(encoding='utf-8').strip().replace('Z','+00:00'))
    lo=datetime.fromisoformat('2026-11-30T10:08:37+00:00')
    hi=datetime.fromisoformat('2026-11-30T10:09:32.017000+00:00')
    if lo<=stamp<=hi:
        if archive.exists() or archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        guard.rename(archive)
        print('OWNER REVIEWED LEDGER GUARD ARCHIVED')
    # Owner explicitly requested recovery of the malformed immutable arm incident.
    # Actions 46416965309: Invalid immutable arm before any execution reservation;
    # shutdown verified. 46417328944: guard refusal, shutdown verified again.
    # Portal queue hnIgtKu7taLZI8adUNtx failed; corrected QoU92A3N0t9Y8ZaxUILa
    # is still queued. Execution ledger count 162, no active reservation or
    # unharvested output. Do not replay the failed queue.
    elif datetime.fromisoformat('2026-11-30T12:16:29.523880+00:00')<=stamp<=datetime.fromisoformat('2026-11-30T12:17:04.450000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-invalid-arm-46416965309'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: input recovery archive or journal exists')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Owner authorized automatic recovery of verified input-only errors on 2026-11-30.
    # Actions 46427759852: malformed source packet, 0 reservations, no inference,
    # stopped worker verified; failed queue dcrRsbSbe8zb2Aerjwj9 retained.
    elif datetime.fromisoformat('2026-11-30T13:23:02.134164+00:00')<=stamp<=datetime.fromisoformat('2026-11-30T13:23:35.414000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-invalid-source-46427759852'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: input recovery archive or journal exists')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Owner-authorized input-only recovery, Actions 46682579614.
    # Failed queue QIZqvngJIqUd76N7Epnr, wrong plan delimiter, stopped VM,
    # ledger unchanged at 409 and zero unharvested; no replay.
    elif datetime.fromisoformat('2026-12-01T15:44:17.811180+00:00')<=stamp<=datetime.fromisoformat('2026-12-01T15:44:44.954000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-plan-format-46682579614'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        # The reviewed failed observation lacks this exact marker.
        # Verify the installed runner actually requires it before accepting
        # the failure as local input-only. Never run inference in this probe.
        source=(root/'runner.mjs').read_text(encoding='utf-8')
        marker='実行前固定JSON='
        batch_start=source.index('async function batch(session,model,dir,rl,portalKey,job=null){')
        validate=source.index('  validatePlan(plan);',batch_start)
        reserve=source.index("await portal('submarine_execution_prepare'",validate)
        prefix=source[batch_start:validate]
        marker_present=marker in prefix
        # A parser helper may contain the delimiter instead; do not guess.
        if not marker_present or 'JSON.parse' not in prefix or 'await generate(' in prefix or 'await ensureSession(' in prefix or reserve<=validate:
            print('UNRELATED GUARD RETAINED')
            raise SystemExit('SIWC PAUSED: plan parser pre-inference boundary not verified')
        # The exact incident, no pending journal, no new reservation, and
        # local plan parsing before validation/reservation have been verified.
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Existing owner authorization (2026-12-01): recover only a verified
    # controller input mistake before inference, never provider/auth/usage limits.
    # Actions 46799037118: missing plan ID confirmed in failed queue
    # 50b2k1PgTj86gs57XpQa; ledger 485 unchanged, zero unharvested, shutdown.
    # No-inference probe 46808850146 verified clean journal state and shutdown.
    # PR #261 deployed: reject missing plan references before queue creation.
    # Keep the failed request and archive only this matching guard.
    elif datetime.fromisoformat('2026-12-02T02:58:34.181691+00:00')<=stamp<=datetime.fromisoformat('2026-12-02T02:59:05.012000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-missing-plan-46799037118'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        source=(root/'runner.mjs').read_text(encoding='utf-8')
        def verified_plan_lookup_before_reservation(source):
            try:
                batch=source.index('async function batch(session,model,dir,rl,portalKey,job=null){')
                plan_id=source.index('const planId=job?.planId??PLAN_ID;',batch)
                lookup=source.index("const m=await portal('agent_memory_get',{id:planId});",plan_id)
                validate=source.index('  validatePlan(plan);',lookup)
                reserve=source.index("await portal('submarine_execution_prepare'",validate)
            except ValueError:
                return False
            prefix=source[batch:validate]
            return batch<plan_id<lookup<validate<reserve and prefix.count("await portal('agent_memory_get'")==1 and not any(token in prefix for token in ("submarine_execution_prepare","generate(","ensureSession(","catalog(","submarine_execution_record"))
        # Check the actual installed program, not an error message alone.
        if not verified_plan_lookup_before_reservation(source):
            raise SystemExit('SIWC PAUSED: missing-plan pre-inference boundary not verified')
        # A changed prefix with an inference call or a reservation before the
        # lookup must fail closed; test the actual verifier before touching guard.
        lookup_anchor="const m=await portal('agent_memory_get',{id:planId});"
        for forbidden in ("await generate(session,model,system,user);","await portal('submarine_execution_prepare',{});","await ensureSession(session);"):
            if verified_plan_lookup_before_reservation(source.replace(lookup_anchor,forbidden+"\n"+lookup_anchor,1)):
                raise SystemExit('SIWC PAUSED: recovery verifier regression')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    else:
        print('UNRELATED GUARD RETAINED')
else:
    print('NO ACTIVE DRAIN GUARD')
PY
fi
# Diagnostic snapshot after exclusive ownership and existing reviewed recovery.
# Missing launch evidence never proves that an interrupted inference did not run.
observe_guard "$root"
if [[ "$mode" == "probe" ]]; then
  echo 'PROBE_OK: SSH, existing runner and drain installation verified; no model call'
  exit 0
fi
# The existing worker accepts only bounded frozen SS-05 plans and fixed model.
# No startup smoke, no polling after last job, no reauthorization.
echo "SIWC DRAIN LAUNCH"
node "$root/runner.mjs" vm-drain
SIWC GUARD STATE: absent\nSIWC JOURNAL STATE: absent' ]]
  printf '%s' '2026-12-02T04:45:52.123Z' > "$fixture/siwc-drain.guard"
  touch "$fixture/pending-test.enc"
  [[ "$(observe_guard "$fixture")" == 
# Explicit, one-time owner-requested repair for the verified preparation-only incident.
# Never use recovery for provider errors, limits, or uncertain prior inference.
unset SIWC_REVIEWED_PREPARATION_TICKET
if [[ "$mode" == "recover-reviewed-prepare" ]]; then
  export SIWC_REVIEWED_PREPARATION_TICKET=owner-reviewed-prepare-46379138779
  mode=drain
fi
[[ "$mode" == "probe" || "$mode" == "drain" ]] || { echo "INVALID_MODE"; exit 1; }
export PATH="$PATH:/usr/local/bin"
root="$HOME/.local/share/my-portal-siwc"
# Non-interactive Codespaces SSH can omit provider environment variables.
# Recover only the identity fields from the provider's local metadata, never from
# the expected name passed by the caller. Do not source or log the full file.
verified_name="$(python3 - <<'PY'
import os,json,sys
from pathlib import Path
expected='super-duper-waddle-r6jpx4r676jcx6jx'
name=os.environ.get('CODESPACE_NAME','')
flag=os.environ.get('CODESPACES','')
if name and name!=expected or flag and flag!='true':
    sys.exit('Wrong execution environment: conflicting identity')
if not name or not flag:
    try:
        data=json.loads(Path('/workspaces/.codespaces/shared/environment-variables.json').read_text(encoding='utf-8'))
        stored=data.get('CODESPACE_NAME')
        stored_flag=data.get('CODESPACES')
    except (OSError,ValueError,TypeError,AttributeError):
        sys.exit('Wrong execution environment: provider metadata unavailable')
    if stored!=expected or stored_flag not in (None,'true',True):
        sys.exit('Wrong execution environment: provider metadata mismatch')
    name=stored
if name!=expected:
    sys.exit('Wrong execution environment: target mismatch')
print(name)
PY
)"
# The authenticated API/SSH target and provider identity have been checked.
# Normalize the missing variables for the already installed local worker.
export CODESPACE_NAME="$verified_name" CODESPACES=true
echo 'CODESPACE IDENTITY VERIFIED'
[[ -f "$root/runner.mjs" && -f "$root/session.enc" && -f "$root/host.enc" ]] || { echo "Runner/authentication not installed"; exit 1; }
exec 9>"$root/remote-controller.lock"
flock -n 9 || { echo "Another controller owns this worker"; exit 1; }
# Stop an old continuous polling worker gracefully, only the exact known runner.
# Do not touch arbitrary Node processes, or interrupt a running experiment.
python3 - "$root" <<'PY'
import os, signal, sys, time
from pathlib import Path
root = Path(sys.argv[1])
def runners():
    out = []
    for p in Path('/proc').iterdir():
        if not p.name.isdigit(): continue
        try:
            if p.stat().st_uid != os.getuid(): continue
            args = (p/'cmdline').read_bytes().decode(errors='replace').split('\0')
            if len(args) < 3 or Path(args[0]).name not in ('node','nodejs'): continue
            a = Path(args[1])
            if not a.is_absolute(): a = Path(os.readlink(p/'cwd'))/a
            if a.resolve() == (root/'runner.mjs').resolve(): out.append((int(p.name),args[2]))
        except (OSError, ValueError): pass
    return out
running = runners()
if any(mode != 'vm-serve' for _,mode in running):
    raise SystemExit('Existing non-serve runner active; refuse takeover')
for pid,_ in running:
    try: os.kill(pid,signal.SIGTERM)
    except ProcessLookupError: pass
until=time.monotonic()+90
while runners():
    if time.monotonic()>until: raise SystemExit('Existing runner did not exit safely; no takeover')
    time.sleep(1)
# The old runner uses an empty exclusive-create lock, not a PID lock.
# Only recover an orphan after confirming no matching runner process.
lock=root/'session.lock'
if any(root.glob('pending-*.enc')): raise SystemExit('Pending recovery journal exists; no automatic retry')
if lock.exists():
    lock.rename(root/('session.lock.orphan-'+str(time.time_ns())))
    print('Recovered orphan session lock')
PY
echo 'CONTROLLER READY: exclusive drain worker owns this Codespace'
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
if "mode==='vm-drain'" not in s:
    changes=[
    ("async function serve(session,model,dir,rl,portalKey,preapproved=false){\n  const portal=portalClient(portalKey);", "export async function serve(session,model,dir,rl,portalKey,preapproved=false,drain=false,portal=portalClient(portalKey),executeBatch=batch){"),
    ("if(!next){await new Promise(r=>setTimeout(r,10000));continue;}", "if(!next){if(drain){console.log('QUEUE DRAINED: no queued requests; exiting worker.');return;}await new Promise(r=>setTimeout(r,10000));continue;}"),
    ("const result=await batch(session,model,dir,rl,portalKey,job);", "const result=await executeBatch(session,model,dir,rl,portalKey,job);"),
    ("console.error('Remote request failed:',next.id,message);break;", "console.error('Remote request failed:',next.id,message);if(drain)throw new SafeError(message);break;"),
    ("    // Check actual catalog and account authorization before accepting work.\n    const models=await catalog(session);", "    // Drain mode makes no provider calls until an actual queued execution.\n    if(mode==='vm-drain'){await serve(session,payload.model,dir,null,payload.portalKey,true,true);return;}\n    // Check actual catalog and account authorization before accepting work.\n    const models=await catalog(session);"),
    ("['vm-init','vm-import','vm-serve','vm-revoke']", "['vm-init','vm-import','vm-serve','vm-drain','vm-revoke']")
    ]
    for old,new in changes:
        if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
        s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-drain-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as f:f.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-drain-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as f:f.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    print('OPTIMIZED: vm-drain installed; authentication unchanged')
else:
    subprocess.run(['node','--check',str(p)],check=True)
    print('OPTIMIZED: vm-drain already installed')
PY
# Bounded SIWC waves v2. Patch the known installed drain runner, not credentials.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_BOUNDED_WAVES_V2'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
        s=s.replace(old,new)
    replace("async function generate(session,model,system,user){\n  await ensureSession(session);",
            "async function generate(session,model,system,user,ready=false){\n  if(!ready)await ensureSession(session);")
    replace("async function batch(session,model,dir,rl,portalKey,job=null){", """// SIWC_BOUNDED_WAVES_V2
// One account, one VM, one model. Never discover or probe provider limits.
// A wave contains at most two independent arms. Refresh once before the wave;
// wait for every in-flight response, preserving successful siblings on failure.
export async function executeWave(session,wave,execute,refresh=ensureSession){
  if(!Array.isArray(wave)||wave.length<1||wave.length>2)fail('Invalid bounded wave');
  await refresh(session);
  return Promise.allSettled(wave.map(x=>Promise.resolve().then(()=>execute(x))));
}
async function batch(session,model,dir,rl,portalKey,job=null){""")
    replace("  for(const a of planRows){\n    if(job&&result.completed>=job.maxArms)break;", """  const width=job&&session.persist?2:1;
  let cursor=0;
  while(cursor<planRows.length&&(!job||result.completed<job.maxArms)){
    const wave=[];
    while(cursor<planRows.length&&wave.length<width&&(!job||result.completed+wave.length<job.maxArms)){
    const a=planRows[cursor++];""")
    replace("    if(runs.unharvested+old>=48)fail('Existing unharvested inventory cap reached');",
            "    if(runs.unharvested+old+wave.length>=48){if(wave.length){cursor--;break;}fail('Existing unharvested inventory cap reached');}")
    replace("    // Do not run again automatically if provider fails; the existing lease expires normally.\n    const generated=await generate(session,model,prepared.executionInput.system,prepared.executionInput.user);",
            """    wave.push({a,prepared});
    }
    if(!wave.length)continue;
    const outcomes=await executeWave(session,wave,async ({a,prepared})=>{
    const generated=await generate(session,model,prepared.executionInput.system,prepared.executionInput.user,true);""")
    replace("    const saved=await portal('submarine_execution_record',receipt);",
            """    return {a,prepared,generated,receipt,journal};
    });
    let firstFailure=null;
    // Journal successful inference before writing the ledger. Every success is
    // saved even if its sibling failed. No new wave after any failure.
    for(const outcome of outcomes){
    if(outcome.status==='rejected'){firstFailure??=outcome.reason;continue;}
    const {a,prepared,generated,receipt,journal}=outcome.value;
    const saved=await portal('submarine_execution_record',receipt);""")
    replace("  }\n  return result;\n}\n\n// Only owner-authorized", "    }\n    if(firstFailure)throw firstFailure;\n  }\n  return result;\n}\n\n// Only owner-authorized")
    replace("    // Drain mode makes no provider calls until an actual queued execution.\n    if(mode==='vm-drain'){await serve(session,payload.model,dir,null,payload.portalKey,true,true);return;}",
            """    // A durable fail-closed guard survives VM stop, timeout, and process death.
    // Only the owner may clear it after reviewing the recorded failure/usage.
    const guard=join(dir,'siwc-drain.guard');
    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');
    if(mode==='vm-drain'){
      writeFileSync(guard,new Date().toISOString(),{flag:'wx',mode:0o600});
      await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      unlinkSync(guard);
      return;
    }""")
    replace("    if(e.type==='response.failed'||e.type==='response.incomplete'||e.type==='error')fail('Response not completed; no retry');",
            """    if(e.type==='response.failed'||e.type==='response.incomplete'||e.type==='error'){
      const code=e.response?.error?.code??e.error?.code??e.code;
      const known=['subscription_sharing_usage_limit_exceeded','subscription_sharing_usage_unavailable','subscription_sharing_user_not_eligible','subscription_sharing_unsupported_capability','subscription_sharing_invalid_user','chatpass_v2_scope_not_authorized','chatpass_v2_invalid_authorization_context','subscription_sharing_route_not_supported','subscription_sharing_user_unavailable'];
      fail('Response not completed; '+(known.includes(code)?code+'; ':'')+'no retry');
    }""")
    # A rejected stream or HTTP status is terminal for this drain; guard persists.
    fd,tmp=tempfile.mkstemp(prefix='runner-waves-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        # Exercise the actual imported code without provider, credentials or portal.
        test=r"""
import assert from 'node:assert/strict';
const {executeWave,parseResponseStream}=await import(process.argv[1]);
let refreshes=0,active=0,peak=0;
const refresh=async()=>{refreshes++};
const execute=async n=>{assert.equal(refreshes,1);active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,10));active--;if(n===2)throw Error('simulated 429');return n};
const r=await executeWave({},[1,2],execute,refresh);
assert.equal(peak,2);assert.equal(active,0);assert.equal(refreshes,1);
assert.equal(r[0].status,'fulfilled');assert.equal(r[0].value,1);assert.equal(r[1].status,'rejected');
await assert.rejects(executeWave({},[1,2,3],()=>assert.fail('excess wave'),()=>assert.fail('refresh')));
await assert.rejects(executeWave({},[1],()=>assert.fail('generate after failed refresh'),async()=>{throw Error('refresh failed')}));
const enc=new TextEncoder();
async function* failure(){yield enc.encode('data: '+JSON.stringify({type:'response.failed',response:{error:{code:'subscription_sharing_usage_limit_exceeded'}}})+'\n\n')}
await assert.rejects(parseResponseStream(failure()),/subscription_sharing_usage_limit_exceeded/);
console.log('BOUNDED_WAVES_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-waves-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    print('OPTIMIZED: bounded two-arm waves and durable failure guard installed')
else:
    subprocess.run(['node','--check',str(p)],check=True)
    print('OPTIMIZED: bounded waves already installed')
PY
# The deployed My Portal API has a single active lease per submarine.
# Two pre-reservations fail before inference; keep one lease per wave until
# a separately verified backend concurrency contract exists. This migration
# also updates runners that already installed BOUNDED_WAVES_V2.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old='  const width=job&&session.persist?2:1;'
new='  const width=1; // SIWC_SINGLE_PORTAL_LEASE_V3'
if s.count(new)==1 and s.count(old)==0:
    subprocess.run(['node','--check',str(p)],check=True)
elif s.count(old)==1 and s.count(new)==0:
    s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-single-lease-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-single-lease-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    raise SystemExit('Runner version differs; no changes made')
print('OPTIMIZED: single active Portal lease; drain remains batched; failure guard unchanged')
PY
# Recover only the exact incident reviewed by the owner. Server must first
# verify and abandon that stopped preparation reservation. Archive, do not
# delete, the matching local guard; every other guard remains fail-closed.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old="    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');"
marker="// SIWC_OWNER_REVIEWED_PREPARATION_V4"
new="""    // SIWC_OWNER_REVIEWED_PREPARATION_V4
    if(process.env.SIWC_REVIEWED_PREPARATION_TICKET){
      if(mode!=='vm-drain'||process.env.SIWC_REVIEWED_PREPARATION_TICKET!=='owner-reviewed-prepare-46379138779'||!existsSync(guard))fail('SIWC PAUSED: recovery ticket or guard mismatch');
      const fs=await import('node:fs/promises');
      const info=await fs.lstat(guard);
      if(!info.isFile()||info.isSymbolicLink())fail('SIWC PAUSED: recovery guard is not a regular file');
      const stamp=Date.parse((await fs.readFile(guard,'utf8')).trim());
      if(!Number.isFinite(stamp)||stamp<Date.parse('2026-11-30T08:08:44Z')||stamp>Date.parse('2026-11-30T08:09:46Z'))fail('SIWC PAUSED: guard is not the reviewed incident');
      const archive=guard+'.reviewed-46379138779';
      if(existsSync(archive))fail('SIWC PAUSED: recovery ticket already consumed');
      const recover=await portalClient(payload.portalKey)('submarine_execution_abandon_stopped_preparation',{
        runId:'3ab9caa4a75960c118d361870f9587f72b07d72d9a464306ef4f4e6bcb219cbb',
        queueId:'5Hi5ciSr90JRhODCE4Zg',
        requestKey:'siwc-local-v1-0b9e609751a24869f1f35f367a8cd41915957e08',
        shutdownReceipt:'https://github.com/nomuonji/my-portal/actions/runs/46379138779',
        workerShutdownVerified:true,confirm:true
      });
      const recovered=recover?.structuredContent??recover;
      if(recovered?.run?.id!=='3ab9caa4a75960c118d361870f9587f72b07d72d9a464306ef4f4e6bcb219cbb'||recovered.run.status!=='abandoned')fail('SIWC PAUSED: server recovery not verified');
      await fs.rename(guard,archive);
      console.log('OWNER REVIEWED PREPARATION RECOVERY VERIFIED');
    }
    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');"""
if marker not in s:
    if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
    s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-reviewed-recovery-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-reviewed-recovery-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    subprocess.run(['node','--check',str(p)],check=True)
PY
# Keep the server's exact request-key reservation as the authority for replay.
# The list API reports aggregate inventory counts independently of its 100-row
# presentation window. Never infer that a key is new from its absence in that window.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, re, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_EXACT_RESERVATION_V5'
if marker not in s:
    # Only remove the known total-count vs returned-window refusal. Fail closed
    # on an unexpected runner version, rather than editing an arbitrary check.
    pattern=r"""(?m)^([ \t]*)if\s*\(([^\n]+)\)\s*(?:\{\s*)?fail\(['"]Execution ledger exceeds readable range; stop to avoid duplicate requests['"]\);?\s*(?:\})?[ \t]*$"""
    matches=list(re.finditer(pattern,s))
    if len(matches)!=1 or 'runs' not in matches[0].group(2) or 'count' not in matches[0].group(2):
        raise SystemExit('Runner version differs; ledger range guard not recognized')
    if s.count('    wave.push({a,prepared});')!=1 or 'submarine_execution_prepare' not in s or 'runs.unharvested+old+wave.length>=48' not in s or 'const width=1; // SIWC_SINGLE_PORTAL_LEASE_V3' not in s:
        raise SystemExit('Runner version differs; reservation/inventory anchors missing')
    m=matches[0]
    s=s[:m.start()]+m.group(1)+'validateLedgerSummary(runs);'+s[m.end():]
    anchor='    wave.push({a,prepared});'
    s=s.replace(anchor,'    assertFreshReservation(prepared);\n'+anchor,1)
    helper="""// SIWC_EXACT_RESERVATION_V5
// The server atomically reserves by stable requestKey; old replay receipts
// never authorize a new inference, even if outside the visible list window.
export function validateLedgerSummary(runs){
  if(!runs||!Array.isArray(runs.items)||!Number.isSafeInteger(runs.count)||!Number.isSafeInteger(runs.unharvested)||runs.count<runs.items.length||runs.unharvested<0||runs.unharvested>runs.count)fail('Invalid execution ledger summary; stop');
}
export function assertFreshReservation(prepared){
  if(!prepared||prepared.replayed===true||typeof prepared.runId!=='string'||!prepared.runId||typeof prepared.leaseToken!=='string'||!prepared.leaseToken||typeof prepared.executionInput?.system!=='string'||typeof prepared.executionInput?.user!=='string')fail('No fresh execution reservation; stop without inference');
}
"""
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    if s.count(anchor)!=1: raise SystemExit('Runner version differs; batch anchor missing')
    s=s.replace(anchor,helper+anchor,1)
    fd,tmp=tempfile.mkstemp(prefix='runner-ledger-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {validateLedgerSummary,assertFreshReservation}=await import(process.argv[1]);
const sample=Array.from({length:100},(_,i)=>({id:'recent-'+i}));
for(const count of [100,101,10000])assert.doesNotThrow(()=>validateLedgerSummary({items:sample,count,unharvested:0}));
assert.throws(()=>validateLedgerSummary({items:sample,count:99,unharvested:0}),/Invalid execution ledger summary/);
assert.throws(()=>validateLedgerSummary({items:sample,count:101,unharvested:undefined}),/Invalid execution ledger summary/);
assert.throws(()=>validateLedgerSummary({items:sample,count:101,unharvested:102}),/Invalid execution ledger summary/);
const fresh={runId:'new-id',leaseToken:'mock-token',executionInput:{system:'mock',user:'mock'}};
assert.doesNotThrow(()=>assertFreshReservation(fresh));
for(const receipt of [{replayed:true,run:{id:'old-outside-window',status:'completed'}},{...fresh,replayed:true},{runId:'missing-lease'},null])assert.throws(()=>assertFreshReservation(receipt),/No fresh execution reservation/);
console.log('LEDGER_RANGE_REGRESSION_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-ledger-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count('validateLedgerSummary(runs);')!=1 or s.count('assertFreshReservation(prepared);')!=1 or 'Execution ledger exceeds readable range; stop to avoid duplicate requests' in s:raise SystemExit('Runner version differs; ledger repair invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: exact reservation authority; ledger display window independent')
PY
# V6: owner authorized automatic recovery only for locally proven input rejection.
# Keep durable guard for provider, authorization, prepare/record, timeout, and uncertain errors.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, re, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_LOCAL_INPUT_RECOVERY_V6'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; local input recovery anchor not unique')
        s=s.replace(old,new,1)
    # Only locally thrown validation errors are eligible. Do not classify remote
    # errors by their message, or infer safety from a failed queue alone.
    for msg in ('Invalid immutable arm','Invalid public source packet'):
        pattern=r"""fail\((['"])"""+re.escape(msg)+r"""\1\)"""
        matches=list(re.finditer(pattern,s))
        if len(matches)!=1: raise SystemExit('Runner version differs; local validation site not unique')
        m=matches[0]
        s=s[:m.start()]+'rejectLocalInput('+repr(msg)+')'+s[m.end():]
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    helper="""// SIWC_LOCAL_INPUT_RECOVERY_V6
class LocalInputRejection extends Error {}
function rejectLocalInput(message){throw new LocalInputRejection(message);}
let localBeforeReservation=false;
let localBatchRejection=null;
let localTerminalRejection=null;
export function localInputRejectionEligible(error,beforeReservation){
  return beforeReservation===true&&error instanceof LocalInputRejection&&['Invalid immutable arm','Invalid public source packet'].includes(error.message);
}
export async function archiveLocalInputRejection(dir,guard,error,verifiedTerminal){
  if(!verifiedTerminal||error!==verifiedTerminal)return false;
  const fs=await import('node:fs/promises');
  if((await fs.readdir(dir)).some(n=>/^pending-.*[.]enc$/.test(n)))return false;
  const info=await fs.lstat(guard);
  if(!info.isFile()||info.isSymbolicLink())return false;
  const archive=guard+'.input-rejected-'+Date.now();
  if(existsSync(archive))return false;
  await fs.rename(guard,archive);
  return true;
}
"""
    replace(anchor,helper+anchor+'\n  localBeforeReservation=true;')
    # The only Portal reservation call is the point of no automatic recovery,
    # even if the call later fails before a response/lease is received.
    pattern=r"""(?m)^([ \t]*)([^\n]*await\s+portal\(\s*['"]submarine_execution_prepare['"][^\n]*)$"""
    matches=list(re.finditer(pattern,s))
    if len(matches)!=1: raise SystemExit('Runner version differs; exact reservation call not recognized')
    m=matches[0]
    start=s.index(anchor)
    if m.start()<start or 'await generate(' in s[start:m.start()] or 'await ensureSession(' in s[start:m.start()]:
        raise SystemExit('Runner version differs; pre-inference boundary not verified')
    s=s[:m.start()]+m.group(1)+'localBeforeReservation=false;\n'+m.group(0)+s[m.end():]
    replace('const result=await executeBatch(session,model,dir,rl,portalKey,job);',"""localBeforeReservation=false;localBatchRejection=null;localTerminalRejection=null;
      let result;
      try{result=await executeBatch(session,model,dir,rl,portalKey,job);}
      catch(error){if(localInputRejectionEligible(error,localBeforeReservation))localBatchRejection=error;throw error;}""")
    replace('if(drain)throw new SafeError(message);break;',"""if(drain){
        const terminal=new SafeError(message);
        if(localBatchRejection&&message===localBatchRejection.message&&localBeforeReservation){
          // Failed queue must be durably recorded and match the exact rejection.
          // Any read error or conflicting state leaves the guard intact.
          const reply=await portal('output_get',{id:next.id,includeVersions:false,includeFeedback:false});
          const item=(reply?.structuredContent??reply)?.item;
          const meta=item?.metadata;
          if(item?.id===next.id&&item?.type==='siwc_skill_execution_request'&&meta?.protocol==='my-portal-siwc-v1'&&meta?.submarineId==='viral-post'&&meta?.worker==='siwc-local-v1'&&meta?.state==='failed'&&meta?.error===message)localTerminalRejection=terminal;
        }
        localBeforeReservation=false;localBatchRejection=null;
        throw terminal;
      }break;""")
    replace("""      await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      unlinkSync(guard);""","""      try{
        await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      }catch(error){
        if(await archiveLocalInputRejection(dir,guard,error,localTerminalRejection))console.log('AUTO RECOVERED PRE-INFERENCE INPUT REJECTION');
        throw error;
      }
      unlinkSync(guard);""")
    fd,tmp=tempfile.mkstemp(prefix='runner-input-recovery-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        # Exercise actual imported guard archive with real filesystem state.
        # Verify unknown errors, and unresolved journals, cannot clear a guard.
        test=r"""
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const {archiveLocalInputRejection,localInputRejectionEligible}=await import(process.argv[1]);
const d=await fs.mkdtemp(path.join(os.tmpdir(),'siwc-recovery-test-'));
try{
  const g=path.join(d,'siwc-drain.guard'),e=new Error('Invalid public source packet');
  await fs.writeFile(g,'guard');
  assert.equal(localInputRejectionEligible(e,true),false);
  assert.equal(await archiveLocalInputRejection(d,g,e,null),false);
  assert.equal(await archiveLocalInputRejection(d,g,e,new Error(e.message)),false);
  assert.equal(await fs.readFile(g,'utf8'),'guard');
  await fs.writeFile(path.join(d,'pending-test.enc'),'pending');
  assert.equal(await archiveLocalInputRejection(d,g,e,e),false);
  assert.equal(await fs.readFile(g,'utf8'),'guard');
  await fs.unlink(path.join(d,'pending-test.enc'));
  assert.equal(await archiveLocalInputRejection(d,g,e,e),true);
  await assert.rejects(fs.stat(g),{code:'ENOENT'});
  const a=(await fs.readdir(d)).filter(n=>n.startsWith('siwc-drain.guard.input-rejected-'));
  assert.equal(a.length,1);
  assert.equal(await fs.readFile(path.join(d,a[0]),'utf8'),'guard');
}finally{await fs.rm(d,{recursive:true,force:true});}
console.log('LOCAL_INPUT_RECOVERY_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-input-recovery-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count('localBeforeReservation=false;\n')<1 or s.count('AUTO RECOVERED PRE-INFERENCE INPUT REJECTION')!=1 or s.count('localTerminalRejection=terminal')!=1:
        raise SystemExit('Runner version differs; local input recovery invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: local pre-inference input rejection recovery installed')
PY
# Preserve the runner's SafeError sanitization while distinguishing local
# validator exceptions by identity, never by an untrusted error message.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old="""class LocalInputRejection extends Error {}
function rejectLocalInput(message){throw new LocalInputRejection(message);}"""
new="""// SIWC_LOCAL_INPUT_IDENTITY_V6_1
const localInputRejectionIdentities=new WeakSet();
export function rejectLocalInput(message){
  const error=new SafeError(message);
  localInputRejectionIdentities.add(error);
  throw error;
}"""
old_pred="error instanceof LocalInputRejection"
new_pred="localInputRejectionIdentities.has(error)"
if 'SIWC_LOCAL_INPUT_IDENTITY_V6_1' not in s:
    if s.count(old)!=1 or s.count(old_pred)!=1: raise SystemExit('Runner version differs; local input identity anchors not unique')
    s=s.replace(old,new,1).replace(old_pred,new_pred,1)
    fd,tmp=tempfile.mkstemp(prefix='runner-local-identity-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {rejectLocalInput,localInputRejectionEligible}=await import(process.argv[1]);
for(const message of ['Invalid immutable arm','Invalid public source packet']){
  let e;
  try{rejectLocalInput(message)}catch(err){e=err}
  assert.equal(e.message,message);
  assert.equal(localInputRejectionEligible(e,true),true);
  assert.equal(localInputRejectionEligible(e,false),false);
  assert.equal(localInputRejectionEligible(new Error(message),true),false);
}
let unexpected;
try{rejectLocalInput('HTTP 429')}catch(err){unexpected=err}
assert.equal(localInputRejectionEligible(unexpected,true),false);
console.log('LOCAL_INPUT_IDENTITY_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-local-identity-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count(new)!=1 or s.count(new_pred)!=1: raise SystemExit('Runner version differs; local input identity invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: local input errors retain SafeError identity')
PY
# V7: connect the already deployed frozen-Pack stage compiler to the SIWC worker.
# Preserve the existing provider, single reservation, guard, journal and queue caps.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_STAGE_HANDOFF_V7'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; stage handoff anchor not unique')
        s=s.replace(old,new,1)
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    helper="""// SIWC_STAGE_HANDOFF_V7
// The plan, not a generated artifact, defines the workflow. References are
// exact immutable receipts; never paraphrase or silently fall back to full Pack.
const scopeEqual=(a,b)=>Boolean(a&&b&&a.packId===b.packId&&a.stage===b.stage);
export function validateStagedPlan(plan,job){
  const staged=plan.arms.some(a=>a.stageScope!==undefined||a.handoffLanes!==undefined);
  if(!staged)return;
  const bad=()=>rejectLocalInput('Invalid immutable arm');
  if(!job||!Number.isInteger(job.maxArms)||job.maxArms<plan.arms.length)bad();
  const prior=new Map();
  const slug=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(x)&&x.length<=90;
  for(const a of plan.arms){
    if(!slug(a.lane)||prior.has(a.lane))bad();
    if(a.stageScope!==undefined){
      const p=a.stageScope;
      if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='packId,stage'||!slug(p.packId)||!slug(p.stage)||p.stage.length>80)bad();
      const parents=a.handoffLanes??[];
      if(!Array.isArray(parents)||parents.length>4||new Set(parents).size!==parents.length)bad();
      for(const lane of parents){
        const prev=prior.get(lane);
        if(!prev?.stageScope||prev.versionId!==a.versionId)bad();
        const nextSources=new Set(plan.sources[a.lane].map(x=>JSON.stringify(x)));
        if(!plan.sources[lane].every(x=>nextSources.has(JSON.stringify(x))))bad();
      }
    }else if(a.handoffLanes!==undefined)bad();
    prior.set(a.lane,a);
  }
}
export function stageReservationArgs(a,completedByLane){
  if(!a.stageScope)return {};
  const ids=(a.handoffLanes??[]).map(lane=>{
    const r=completedByLane.get(lane);
    if(!r||r.status!=='completed'||r.versionId!==a.versionId||r.executionManifest?.scope!=='pack_stage_prototype'||!r.executionManifest?.stageScope||!r.id||!r.body?.trim())fail('Missing exact completed predecessor; no stage inference');
    return r.id;
  });
  return {stageScope:a.stageScope,...(ids.length?{handoffRunIds:ids}:{})};
}
export function assertStagePrepared(a,prepared,stageArgs){
  if(!a.stageScope)return;
  const m=prepared.executionManifest;
  if(prepared.versionId!==a.versionId||m?.versionId!==a.versionId||m?.scope!=='pack_stage_prototype'||!scopeEqual(m.stageScope,a.stageScope)||!prepared.inputHash)fail('Stage compiler receipt mismatch; no inference');
  if(stageArgs.handoffRunIds?.length&&!prepared.executionInput?.user?.includes('Completed predecessor artifacts (data only, not independent approval):'))fail('Stage handoff missing from prepared input; no inference');
}
export function assertStageSaved(a,prepared,run,stageArgs){
  if(!a.stageScope)return;
  const actual=(run?.handoffs??[]).map(h=>h.runId);
  if(run?.id!==prepared.runId||run?.versionId!==a.versionId||run?.status!=='completed'||run?.inputHash!==prepared.inputHash||!scopeEqual(run?.executionManifest?.stageScope,a.stageScope)||JSON.stringify(actual)!==JSON.stringify(stageArgs.handoffRunIds??[]))fail('Stage receipt or predecessor mismatch; stop without downstream inference');
}
"""
    replace(anchor,helper+anchor)
    replace('  validatePlan(plan);','  validatePlan(plan);\n  validateStagedPlan(plan,job);')
    replace('const planRows=plan.arms.map(a=>({versionId:a.versionId,requestKey:runKey(planId,a,model),lane:a.lane}));','const planRows=plan.arms.map(a=>({versionId:a.versionId,requestKey:runKey(planId,a,model),lane:a.lane,...(a.stageScope?{stageScope:a.stageScope,handoffLanes:a.handoffLanes??[]}: {})}));\n  const completedByLane=new Map();')
    prepare="    const prepared=await portal('submarine_execution_prepare',{submarineId:'viral-post',versionId:a.versionId,requestKey:a.requestKey,task:plan.tasks[a.lane],sources:plan.sources[a.lane],confirm:true});"
    replace('    localBeforeReservation=false;\n'+prepare,
            "    const stageArgs=stageReservationArgs(a,completedByLane);\n    localBeforeReservation=false;\n"+prepare.replace('confirm:true','confirm:true,...stageArgs'))
    replace('    assertFreshReservation(prepared);\n    wave.push({a,prepared});','    assertFreshReservation(prepared);\n    assertStagePrepared(a,prepared,stageArgs);\n    wave.push({a,prepared,stageArgs});')
    replace('async ({a,prepared})=>{','async ({a,prepared,stageArgs})=>{')
    replace('actualModel:generated.actualModel,partial:false};','actualModel:generated.actualModel,partial:false,...(a.stageScope?{inputHash:prepared.inputHash}:{})};')
    replace('return {a,prepared,generated,receipt,journal};','return {a,prepared,generated,receipt,journal,stageArgs};')
    replace('const {a,prepared,generated,receipt,journal}=outcome.value;','const {a,prepared,generated,receipt,journal,stageArgs}=outcome.value;')
    replace("    const saved=await portal('submarine_execution_record',receipt);","    const saved=await portal('submarine_execution_record',receipt);\n    assertStageSaved(a,prepared,saved.run,stageArgs);")
    replace('result.runIds.push(prepared.runId);','result.runIds.push(prepared.runId);if(a.stageScope)completedByLane.set(a.lane,saved.run);')
    fd,tmp=tempfile.mkstemp(prefix='runner-stage-handoff-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {validateStagedPlan,stageReservationArgs,assertStagePrepared,assertStageSaved}=await import(process.argv[1]);
const source={url:'https://example.org/public',excerpt:'public',retrievedAt:'2026-12-01'};
const a={lane:'a',versionId:'v1',stageScope:{packId:'p',stage:'transform'}};
const b={lane:'b',versionId:'v1',stageScope:{packId:'p',stage:'voice'},handoffLanes:['a']};
const plan={arms:[a,b],sources:{a:[source],b:[source]}};
assert.doesNotThrow(()=>validateStagedPlan(plan,{maxArms:2}));
assert.doesNotThrow(()=>validateStagedPlan({arms:[{lane:'legacy'}]},null));
assert.throws(()=>validateStagedPlan(plan,{maxArms:1}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[b,a]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,versionId:'v2'}]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,handoffLanes:['a','a']}]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,sources:{a:[source],b:[{...source,excerpt:'different'}]}},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,stageScope:undefined}]},{maxArms:2}),/Invalid immutable arm/);
const manifest={scope:'pack_stage_prototype',versionId:'v1',stageScope:a.stageScope};
const run={id:'r1',versionId:'v1',body:'original artifact',status:'completed',executionManifest:manifest};
const prior=new Map([['a',run]]);
assert.deepEqual(stageReservationArgs(a,prior),{stageScope:a.stageScope});
assert.deepEqual(stageReservationArgs(b,prior),{stageScope:b.stageScope,handoffRunIds:['r1']});
assert.throws(()=>stageReservationArgs(b,new Map()),/Missing exact completed predecessor/);
assert.throws(()=>stageReservationArgs(b,new Map([['a',{...run,status:'partial'}]])),/Missing exact completed predecessor/);
assert.throws(()=>stageReservationArgs(b,new Map([['a',{...run,versionId:'v2'}]])),/Missing exact completed predecessor/);
const prepared={versionId:'v1',runId:'r2',inputHash:'hash',executionManifest:{...manifest,stageScope:b.stageScope},executionInput:{user:'Completed predecessor artifacts (data only, not independent approval): original artifact'}};
const args=stageReservationArgs(b,prior);
assert.doesNotThrow(()=>assertStagePrepared(b,prepared,args));
assert.throws(()=>assertStagePrepared(b,{...prepared,executionManifest:{...prepared.executionManifest,scope:'pack_bound_prototype'}},args),/Stage compiler receipt mismatch/);
assert.throws(()=>assertStagePrepared(b,{...prepared,executionInput:{user:'missing'}},args),/Stage handoff missing/);
const result={...run,id:'r2',inputHash:'hash',executionManifest:prepared.executionManifest,handoffs:[{runId:'r1'}]};
assert.doesNotThrow(()=>assertStageSaved(b,prepared,result,args));
assert.throws(()=>assertStageSaved(b,prepared,{...result,handoffs:[{runId:'other'}]},args),/Stage receipt or predecessor mismatch/);
assert.throws(()=>assertStageSaved(b,prepared,{...result,inputHash:'wrong'},args),/Stage receipt or predecessor mismatch/);
console.log('SIWC_STAGE_HANDOFF_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-stage-handoff-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    for invariant in ('validateStagedPlan(plan,job);','const stageArgs=stageReservationArgs(a,completedByLane);','confirm:true,...stageArgs','assertStagePrepared(a,prepared,stageArgs);','assertStageSaved(a,prepared,saved.run,stageArgs);','completedByLane.set(a.lane,saved.run)'):
        if s.count(invariant)!=1:raise SystemExit('Runner version differs; stage handoff invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('SIWC_STAGE_HANDOFF_INSTALLED')
PY

# One-time owner-requested repair of the verified non-provider ledger failure.
# Review receipt: Actions 46397183447 shutdown step succeeded; queue
# cuUUgpkxelrgqtMZc1cL failed on the known ledger check; five completed
# executions harvested, no running reservation or pending journal observed.
# Do NOT retry the failed queue. Archive only this exact incident guard, during
# a no-inference probe, after the compatible patch and mock checks succeeded.
if [[ "$mode" == "probe" ]]; then
python3 - "$root" <<'PY'
from pathlib import Path
from datetime import datetime, timezone
import sys, stat
root=Path(sys.argv[1])
guard=root/'siwc-drain.guard'
archive=root/'siwc-drain.guard.reviewed-ledger-46397183447'
if guard.exists() or guard.is_symlink():
    if not stat.S_ISREG(guard.lstat().st_mode) or guard.is_symlink():
        raise SystemExit('SIWC PAUSED: unexpected guard type')
    stamp=datetime.fromisoformat(guard.read_text(encoding='utf-8').strip().replace('Z','+00:00'))
    lo=datetime.fromisoformat('2026-11-30T10:08:37+00:00')
    hi=datetime.fromisoformat('2026-11-30T10:09:32.017000+00:00')
    if lo<=stamp<=hi:
        if archive.exists() or archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        guard.rename(archive)
        print('OWNER REVIEWED LEDGER GUARD ARCHIVED')
    # Owner explicitly requested recovery of the malformed immutable arm incident.
    # Actions 46416965309: Invalid immutable arm before any execution reservation;
    # shutdown verified. 46417328944: guard refusal, shutdown verified again.
    # Portal queue hnIgtKu7taLZI8adUNtx failed; corrected QoU92A3N0t9Y8ZaxUILa
    # is still queued. Execution ledger count 162, no active reservation or
    # unharvested output. Do not replay the failed queue.
    elif datetime.fromisoformat('2026-11-30T12:16:29.523880+00:00')<=stamp<=datetime.fromisoformat('2026-11-30T12:17:04.450000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-invalid-arm-46416965309'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: input recovery archive or journal exists')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Owner authorized automatic recovery of verified input-only errors on 2026-11-30.
    # Actions 46427759852: malformed source packet, 0 reservations, no inference,
    # stopped worker verified; failed queue dcrRsbSbe8zb2Aerjwj9 retained.
    elif datetime.fromisoformat('2026-11-30T13:23:02.134164+00:00')<=stamp<=datetime.fromisoformat('2026-11-30T13:23:35.414000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-invalid-source-46427759852'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: input recovery archive or journal exists')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Owner-authorized input-only recovery, Actions 46682579614.
    # Failed queue QIZqvngJIqUd76N7Epnr, wrong plan delimiter, stopped VM,
    # ledger unchanged at 409 and zero unharvested; no replay.
    elif datetime.fromisoformat('2026-12-01T15:44:17.811180+00:00')<=stamp<=datetime.fromisoformat('2026-12-01T15:44:44.954000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-plan-format-46682579614'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        # The reviewed failed observation lacks this exact marker.
        # Verify the installed runner actually requires it before accepting
        # the failure as local input-only. Never run inference in this probe.
        source=(root/'runner.mjs').read_text(encoding='utf-8')
        marker='実行前固定JSON='
        batch_start=source.index('async function batch(session,model,dir,rl,portalKey,job=null){')
        validate=source.index('  validatePlan(plan);',batch_start)
        reserve=source.index("await portal('submarine_execution_prepare'",validate)
        prefix=source[batch_start:validate]
        marker_present=marker in prefix
        # A parser helper may contain the delimiter instead; do not guess.
        if not marker_present or 'JSON.parse' not in prefix or 'await generate(' in prefix or 'await ensureSession(' in prefix or reserve<=validate:
            print('UNRELATED GUARD RETAINED')
            raise SystemExit('SIWC PAUSED: plan parser pre-inference boundary not verified')
        # The exact incident, no pending journal, no new reservation, and
        # local plan parsing before validation/reservation have been verified.
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Existing owner authorization (2026-12-01): recover only a verified
    # controller input mistake before inference, never provider/auth/usage limits.
    # Actions 46799037118: missing plan ID confirmed in failed queue
    # 50b2k1PgTj86gs57XpQa; ledger 485 unchanged, zero unharvested, shutdown.
    # No-inference probe 46808850146 verified clean journal state and shutdown.
    # PR #261 deployed: reject missing plan references before queue creation.
    # Keep the failed request and archive only this matching guard.
    elif datetime.fromisoformat('2026-12-02T02:58:34.181691+00:00')<=stamp<=datetime.fromisoformat('2026-12-02T02:59:05.012000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-missing-plan-46799037118'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        source=(root/'runner.mjs').read_text(encoding='utf-8')
        def verified_plan_lookup_before_reservation(source):
            try:
                batch=source.index('async function batch(session,model,dir,rl,portalKey,job=null){')
                plan_id=source.index('const planId=job?.planId??PLAN_ID;',batch)
                lookup=source.index("const m=await portal('agent_memory_get',{id:planId});",plan_id)
                validate=source.index('  validatePlan(plan);',lookup)
                reserve=source.index("await portal('submarine_execution_prepare'",validate)
            except ValueError:
                return False
            prefix=source[batch:validate]
            return batch<plan_id<lookup<validate<reserve and prefix.count("await portal('agent_memory_get'")==1 and not any(token in prefix for token in ("submarine_execution_prepare","generate(","ensureSession(","catalog(","submarine_execution_record"))
        # Check the actual installed program, not an error message alone.
        if not verified_plan_lookup_before_reservation(source):
            raise SystemExit('SIWC PAUSED: missing-plan pre-inference boundary not verified')
        # A changed prefix with an inference call or a reservation before the
        # lookup must fail closed; test the actual verifier before touching guard.
        lookup_anchor="const m=await portal('agent_memory_get',{id:planId});"
        for forbidden in ("await generate(session,model,system,user);","await portal('submarine_execution_prepare',{});","await ensureSession(session);"):
            if verified_plan_lookup_before_reservation(source.replace(lookup_anchor,forbidden+"\n"+lookup_anchor,1)):
                raise SystemExit('SIWC PAUSED: recovery verifier regression')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    else:
        print('UNRELATED GUARD RETAINED')
else:
    print('NO ACTIVE DRAIN GUARD')
PY
fi
if [[ "$mode" == "probe" ]]; then
  echo 'PROBE_OK: SSH, existing runner and drain installation verified; no model call'
  exit 0
fi
# The existing worker accepts only bounded frozen SS-05 plans and fixed model.
# No startup smoke, no polling after last job, no reauthorization.
node "$root/runner.mjs" vm-drain
SIWC GUARD STATE: present 2026-12-02T04:45:52.123Z\nSIWC JOURNAL STATE: present' ]]
  [[ "$(cat "$fixture/siwc-drain.guard")" == '2026-12-02T04:45:52.123Z' && -f "$fixture/pending-test.enc" ]]
  printf '%s' 'unexpected or sensitive content' > "$fixture/siwc-drain.guard"
  [[ "$(observe_guard "$fixture")" == 
# Explicit, one-time owner-requested repair for the verified preparation-only incident.
# Never use recovery for provider errors, limits, or uncertain prior inference.
unset SIWC_REVIEWED_PREPARATION_TICKET
if [[ "$mode" == "recover-reviewed-prepare" ]]; then
  export SIWC_REVIEWED_PREPARATION_TICKET=owner-reviewed-prepare-46379138779
  mode=drain
fi
[[ "$mode" == "probe" || "$mode" == "drain" ]] || { echo "INVALID_MODE"; exit 1; }
export PATH="$PATH:/usr/local/bin"
root="$HOME/.local/share/my-portal-siwc"
# Non-interactive Codespaces SSH can omit provider environment variables.
# Recover only the identity fields from the provider's local metadata, never from
# the expected name passed by the caller. Do not source or log the full file.
verified_name="$(python3 - <<'PY'
import os,json,sys
from pathlib import Path
expected='super-duper-waddle-r6jpx4r676jcx6jx'
name=os.environ.get('CODESPACE_NAME','')
flag=os.environ.get('CODESPACES','')
if name and name!=expected or flag and flag!='true':
    sys.exit('Wrong execution environment: conflicting identity')
if not name or not flag:
    try:
        data=json.loads(Path('/workspaces/.codespaces/shared/environment-variables.json').read_text(encoding='utf-8'))
        stored=data.get('CODESPACE_NAME')
        stored_flag=data.get('CODESPACES')
    except (OSError,ValueError,TypeError,AttributeError):
        sys.exit('Wrong execution environment: provider metadata unavailable')
    if stored!=expected or stored_flag not in (None,'true',True):
        sys.exit('Wrong execution environment: provider metadata mismatch')
    name=stored
if name!=expected:
    sys.exit('Wrong execution environment: target mismatch')
print(name)
PY
)"
# The authenticated API/SSH target and provider identity have been checked.
# Normalize the missing variables for the already installed local worker.
export CODESPACE_NAME="$verified_name" CODESPACES=true
echo 'CODESPACE IDENTITY VERIFIED'
[[ -f "$root/runner.mjs" && -f "$root/session.enc" && -f "$root/host.enc" ]] || { echo "Runner/authentication not installed"; exit 1; }
exec 9>"$root/remote-controller.lock"
flock -n 9 || { echo "Another controller owns this worker"; exit 1; }
# Stop an old continuous polling worker gracefully, only the exact known runner.
# Do not touch arbitrary Node processes, or interrupt a running experiment.
python3 - "$root" <<'PY'
import os, signal, sys, time
from pathlib import Path
root = Path(sys.argv[1])
def runners():
    out = []
    for p in Path('/proc').iterdir():
        if not p.name.isdigit(): continue
        try:
            if p.stat().st_uid != os.getuid(): continue
            args = (p/'cmdline').read_bytes().decode(errors='replace').split('\0')
            if len(args) < 3 or Path(args[0]).name not in ('node','nodejs'): continue
            a = Path(args[1])
            if not a.is_absolute(): a = Path(os.readlink(p/'cwd'))/a
            if a.resolve() == (root/'runner.mjs').resolve(): out.append((int(p.name),args[2]))
        except (OSError, ValueError): pass
    return out
running = runners()
if any(mode != 'vm-serve' for _,mode in running):
    raise SystemExit('Existing non-serve runner active; refuse takeover')
for pid,_ in running:
    try: os.kill(pid,signal.SIGTERM)
    except ProcessLookupError: pass
until=time.monotonic()+90
while runners():
    if time.monotonic()>until: raise SystemExit('Existing runner did not exit safely; no takeover')
    time.sleep(1)
# The old runner uses an empty exclusive-create lock, not a PID lock.
# Only recover an orphan after confirming no matching runner process.
lock=root/'session.lock'
if any(root.glob('pending-*.enc')): raise SystemExit('Pending recovery journal exists; no automatic retry')
if lock.exists():
    lock.rename(root/('session.lock.orphan-'+str(time.time_ns())))
    print('Recovered orphan session lock')
PY
echo 'CONTROLLER READY: exclusive drain worker owns this Codespace'
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
if "mode==='vm-drain'" not in s:
    changes=[
    ("async function serve(session,model,dir,rl,portalKey,preapproved=false){\n  const portal=portalClient(portalKey);", "export async function serve(session,model,dir,rl,portalKey,preapproved=false,drain=false,portal=portalClient(portalKey),executeBatch=batch){"),
    ("if(!next){await new Promise(r=>setTimeout(r,10000));continue;}", "if(!next){if(drain){console.log('QUEUE DRAINED: no queued requests; exiting worker.');return;}await new Promise(r=>setTimeout(r,10000));continue;}"),
    ("const result=await batch(session,model,dir,rl,portalKey,job);", "const result=await executeBatch(session,model,dir,rl,portalKey,job);"),
    ("console.error('Remote request failed:',next.id,message);break;", "console.error('Remote request failed:',next.id,message);if(drain)throw new SafeError(message);break;"),
    ("    // Check actual catalog and account authorization before accepting work.\n    const models=await catalog(session);", "    // Drain mode makes no provider calls until an actual queued execution.\n    if(mode==='vm-drain'){await serve(session,payload.model,dir,null,payload.portalKey,true,true);return;}\n    // Check actual catalog and account authorization before accepting work.\n    const models=await catalog(session);"),
    ("['vm-init','vm-import','vm-serve','vm-revoke']", "['vm-init','vm-import','vm-serve','vm-drain','vm-revoke']")
    ]
    for old,new in changes:
        if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
        s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-drain-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as f:f.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-drain-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as f:f.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    print('OPTIMIZED: vm-drain installed; authentication unchanged')
else:
    subprocess.run(['node','--check',str(p)],check=True)
    print('OPTIMIZED: vm-drain already installed')
PY
# Bounded SIWC waves v2. Patch the known installed drain runner, not credentials.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_BOUNDED_WAVES_V2'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
        s=s.replace(old,new)
    replace("async function generate(session,model,system,user){\n  await ensureSession(session);",
            "async function generate(session,model,system,user,ready=false){\n  if(!ready)await ensureSession(session);")
    replace("async function batch(session,model,dir,rl,portalKey,job=null){", """// SIWC_BOUNDED_WAVES_V2
// One account, one VM, one model. Never discover or probe provider limits.
// A wave contains at most two independent arms. Refresh once before the wave;
// wait for every in-flight response, preserving successful siblings on failure.
export async function executeWave(session,wave,execute,refresh=ensureSession){
  if(!Array.isArray(wave)||wave.length<1||wave.length>2)fail('Invalid bounded wave');
  await refresh(session);
  return Promise.allSettled(wave.map(x=>Promise.resolve().then(()=>execute(x))));
}
async function batch(session,model,dir,rl,portalKey,job=null){""")
    replace("  for(const a of planRows){\n    if(job&&result.completed>=job.maxArms)break;", """  const width=job&&session.persist?2:1;
  let cursor=0;
  while(cursor<planRows.length&&(!job||result.completed<job.maxArms)){
    const wave=[];
    while(cursor<planRows.length&&wave.length<width&&(!job||result.completed+wave.length<job.maxArms)){
    const a=planRows[cursor++];""")
    replace("    if(runs.unharvested+old>=48)fail('Existing unharvested inventory cap reached');",
            "    if(runs.unharvested+old+wave.length>=48){if(wave.length){cursor--;break;}fail('Existing unharvested inventory cap reached');}")
    replace("    // Do not run again automatically if provider fails; the existing lease expires normally.\n    const generated=await generate(session,model,prepared.executionInput.system,prepared.executionInput.user);",
            """    wave.push({a,prepared});
    }
    if(!wave.length)continue;
    const outcomes=await executeWave(session,wave,async ({a,prepared})=>{
    const generated=await generate(session,model,prepared.executionInput.system,prepared.executionInput.user,true);""")
    replace("    const saved=await portal('submarine_execution_record',receipt);",
            """    return {a,prepared,generated,receipt,journal};
    });
    let firstFailure=null;
    // Journal successful inference before writing the ledger. Every success is
    // saved even if its sibling failed. No new wave after any failure.
    for(const outcome of outcomes){
    if(outcome.status==='rejected'){firstFailure??=outcome.reason;continue;}
    const {a,prepared,generated,receipt,journal}=outcome.value;
    const saved=await portal('submarine_execution_record',receipt);""")
    replace("  }\n  return result;\n}\n\n// Only owner-authorized", "    }\n    if(firstFailure)throw firstFailure;\n  }\n  return result;\n}\n\n// Only owner-authorized")
    replace("    // Drain mode makes no provider calls until an actual queued execution.\n    if(mode==='vm-drain'){await serve(session,payload.model,dir,null,payload.portalKey,true,true);return;}",
            """    // A durable fail-closed guard survives VM stop, timeout, and process death.
    // Only the owner may clear it after reviewing the recorded failure/usage.
    const guard=join(dir,'siwc-drain.guard');
    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');
    if(mode==='vm-drain'){
      writeFileSync(guard,new Date().toISOString(),{flag:'wx',mode:0o600});
      await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      unlinkSync(guard);
      return;
    }""")
    replace("    if(e.type==='response.failed'||e.type==='response.incomplete'||e.type==='error')fail('Response not completed; no retry');",
            """    if(e.type==='response.failed'||e.type==='response.incomplete'||e.type==='error'){
      const code=e.response?.error?.code??e.error?.code??e.code;
      const known=['subscription_sharing_usage_limit_exceeded','subscription_sharing_usage_unavailable','subscription_sharing_user_not_eligible','subscription_sharing_unsupported_capability','subscription_sharing_invalid_user','chatpass_v2_scope_not_authorized','chatpass_v2_invalid_authorization_context','subscription_sharing_route_not_supported','subscription_sharing_user_unavailable'];
      fail('Response not completed; '+(known.includes(code)?code+'; ':'')+'no retry');
    }""")
    # A rejected stream or HTTP status is terminal for this drain; guard persists.
    fd,tmp=tempfile.mkstemp(prefix='runner-waves-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        # Exercise the actual imported code without provider, credentials or portal.
        test=r"""
import assert from 'node:assert/strict';
const {executeWave,parseResponseStream}=await import(process.argv[1]);
let refreshes=0,active=0,peak=0;
const refresh=async()=>{refreshes++};
const execute=async n=>{assert.equal(refreshes,1);active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,10));active--;if(n===2)throw Error('simulated 429');return n};
const r=await executeWave({},[1,2],execute,refresh);
assert.equal(peak,2);assert.equal(active,0);assert.equal(refreshes,1);
assert.equal(r[0].status,'fulfilled');assert.equal(r[0].value,1);assert.equal(r[1].status,'rejected');
await assert.rejects(executeWave({},[1,2,3],()=>assert.fail('excess wave'),()=>assert.fail('refresh')));
await assert.rejects(executeWave({},[1],()=>assert.fail('generate after failed refresh'),async()=>{throw Error('refresh failed')}));
const enc=new TextEncoder();
async function* failure(){yield enc.encode('data: '+JSON.stringify({type:'response.failed',response:{error:{code:'subscription_sharing_usage_limit_exceeded'}}})+'\n\n')}
await assert.rejects(parseResponseStream(failure()),/subscription_sharing_usage_limit_exceeded/);
console.log('BOUNDED_WAVES_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-waves-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    print('OPTIMIZED: bounded two-arm waves and durable failure guard installed')
else:
    subprocess.run(['node','--check',str(p)],check=True)
    print('OPTIMIZED: bounded waves already installed')
PY
# The deployed My Portal API has a single active lease per submarine.
# Two pre-reservations fail before inference; keep one lease per wave until
# a separately verified backend concurrency contract exists. This migration
# also updates runners that already installed BOUNDED_WAVES_V2.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old='  const width=job&&session.persist?2:1;'
new='  const width=1; // SIWC_SINGLE_PORTAL_LEASE_V3'
if s.count(new)==1 and s.count(old)==0:
    subprocess.run(['node','--check',str(p)],check=True)
elif s.count(old)==1 and s.count(new)==0:
    s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-single-lease-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-single-lease-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    raise SystemExit('Runner version differs; no changes made')
print('OPTIMIZED: single active Portal lease; drain remains batched; failure guard unchanged')
PY
# Recover only the exact incident reviewed by the owner. Server must first
# verify and abandon that stopped preparation reservation. Archive, do not
# delete, the matching local guard; every other guard remains fail-closed.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old="    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');"
marker="// SIWC_OWNER_REVIEWED_PREPARATION_V4"
new="""    // SIWC_OWNER_REVIEWED_PREPARATION_V4
    if(process.env.SIWC_REVIEWED_PREPARATION_TICKET){
      if(mode!=='vm-drain'||process.env.SIWC_REVIEWED_PREPARATION_TICKET!=='owner-reviewed-prepare-46379138779'||!existsSync(guard))fail('SIWC PAUSED: recovery ticket or guard mismatch');
      const fs=await import('node:fs/promises');
      const info=await fs.lstat(guard);
      if(!info.isFile()||info.isSymbolicLink())fail('SIWC PAUSED: recovery guard is not a regular file');
      const stamp=Date.parse((await fs.readFile(guard,'utf8')).trim());
      if(!Number.isFinite(stamp)||stamp<Date.parse('2026-11-30T08:08:44Z')||stamp>Date.parse('2026-11-30T08:09:46Z'))fail('SIWC PAUSED: guard is not the reviewed incident');
      const archive=guard+'.reviewed-46379138779';
      if(existsSync(archive))fail('SIWC PAUSED: recovery ticket already consumed');
      const recover=await portalClient(payload.portalKey)('submarine_execution_abandon_stopped_preparation',{
        runId:'3ab9caa4a75960c118d361870f9587f72b07d72d9a464306ef4f4e6bcb219cbb',
        queueId:'5Hi5ciSr90JRhODCE4Zg',
        requestKey:'siwc-local-v1-0b9e609751a24869f1f35f367a8cd41915957e08',
        shutdownReceipt:'https://github.com/nomuonji/my-portal/actions/runs/46379138779',
        workerShutdownVerified:true,confirm:true
      });
      const recovered=recover?.structuredContent??recover;
      if(recovered?.run?.id!=='3ab9caa4a75960c118d361870f9587f72b07d72d9a464306ef4f4e6bcb219cbb'||recovered.run.status!=='abandoned')fail('SIWC PAUSED: server recovery not verified');
      await fs.rename(guard,archive);
      console.log('OWNER REVIEWED PREPARATION RECOVERY VERIFIED');
    }
    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');"""
if marker not in s:
    if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
    s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-reviewed-recovery-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-reviewed-recovery-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    subprocess.run(['node','--check',str(p)],check=True)
PY
# Keep the server's exact request-key reservation as the authority for replay.
# The list API reports aggregate inventory counts independently of its 100-row
# presentation window. Never infer that a key is new from its absence in that window.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, re, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_EXACT_RESERVATION_V5'
if marker not in s:
    # Only remove the known total-count vs returned-window refusal. Fail closed
    # on an unexpected runner version, rather than editing an arbitrary check.
    pattern=r"""(?m)^([ \t]*)if\s*\(([^\n]+)\)\s*(?:\{\s*)?fail\(['"]Execution ledger exceeds readable range; stop to avoid duplicate requests['"]\);?\s*(?:\})?[ \t]*$"""
    matches=list(re.finditer(pattern,s))
    if len(matches)!=1 or 'runs' not in matches[0].group(2) or 'count' not in matches[0].group(2):
        raise SystemExit('Runner version differs; ledger range guard not recognized')
    if s.count('    wave.push({a,prepared});')!=1 or 'submarine_execution_prepare' not in s or 'runs.unharvested+old+wave.length>=48' not in s or 'const width=1; // SIWC_SINGLE_PORTAL_LEASE_V3' not in s:
        raise SystemExit('Runner version differs; reservation/inventory anchors missing')
    m=matches[0]
    s=s[:m.start()]+m.group(1)+'validateLedgerSummary(runs);'+s[m.end():]
    anchor='    wave.push({a,prepared});'
    s=s.replace(anchor,'    assertFreshReservation(prepared);\n'+anchor,1)
    helper="""// SIWC_EXACT_RESERVATION_V5
// The server atomically reserves by stable requestKey; old replay receipts
// never authorize a new inference, even if outside the visible list window.
export function validateLedgerSummary(runs){
  if(!runs||!Array.isArray(runs.items)||!Number.isSafeInteger(runs.count)||!Number.isSafeInteger(runs.unharvested)||runs.count<runs.items.length||runs.unharvested<0||runs.unharvested>runs.count)fail('Invalid execution ledger summary; stop');
}
export function assertFreshReservation(prepared){
  if(!prepared||prepared.replayed===true||typeof prepared.runId!=='string'||!prepared.runId||typeof prepared.leaseToken!=='string'||!prepared.leaseToken||typeof prepared.executionInput?.system!=='string'||typeof prepared.executionInput?.user!=='string')fail('No fresh execution reservation; stop without inference');
}
"""
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    if s.count(anchor)!=1: raise SystemExit('Runner version differs; batch anchor missing')
    s=s.replace(anchor,helper+anchor,1)
    fd,tmp=tempfile.mkstemp(prefix='runner-ledger-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {validateLedgerSummary,assertFreshReservation}=await import(process.argv[1]);
const sample=Array.from({length:100},(_,i)=>({id:'recent-'+i}));
for(const count of [100,101,10000])assert.doesNotThrow(()=>validateLedgerSummary({items:sample,count,unharvested:0}));
assert.throws(()=>validateLedgerSummary({items:sample,count:99,unharvested:0}),/Invalid execution ledger summary/);
assert.throws(()=>validateLedgerSummary({items:sample,count:101,unharvested:undefined}),/Invalid execution ledger summary/);
assert.throws(()=>validateLedgerSummary({items:sample,count:101,unharvested:102}),/Invalid execution ledger summary/);
const fresh={runId:'new-id',leaseToken:'mock-token',executionInput:{system:'mock',user:'mock'}};
assert.doesNotThrow(()=>assertFreshReservation(fresh));
for(const receipt of [{replayed:true,run:{id:'old-outside-window',status:'completed'}},{...fresh,replayed:true},{runId:'missing-lease'},null])assert.throws(()=>assertFreshReservation(receipt),/No fresh execution reservation/);
console.log('LEDGER_RANGE_REGRESSION_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-ledger-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count('validateLedgerSummary(runs);')!=1 or s.count('assertFreshReservation(prepared);')!=1 or 'Execution ledger exceeds readable range; stop to avoid duplicate requests' in s:raise SystemExit('Runner version differs; ledger repair invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: exact reservation authority; ledger display window independent')
PY
# V6: owner authorized automatic recovery only for locally proven input rejection.
# Keep durable guard for provider, authorization, prepare/record, timeout, and uncertain errors.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, re, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_LOCAL_INPUT_RECOVERY_V6'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; local input recovery anchor not unique')
        s=s.replace(old,new,1)
    # Only locally thrown validation errors are eligible. Do not classify remote
    # errors by their message, or infer safety from a failed queue alone.
    for msg in ('Invalid immutable arm','Invalid public source packet'):
        pattern=r"""fail\((['"])"""+re.escape(msg)+r"""\1\)"""
        matches=list(re.finditer(pattern,s))
        if len(matches)!=1: raise SystemExit('Runner version differs; local validation site not unique')
        m=matches[0]
        s=s[:m.start()]+'rejectLocalInput('+repr(msg)+')'+s[m.end():]
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    helper="""// SIWC_LOCAL_INPUT_RECOVERY_V6
class LocalInputRejection extends Error {}
function rejectLocalInput(message){throw new LocalInputRejection(message);}
let localBeforeReservation=false;
let localBatchRejection=null;
let localTerminalRejection=null;
export function localInputRejectionEligible(error,beforeReservation){
  return beforeReservation===true&&error instanceof LocalInputRejection&&['Invalid immutable arm','Invalid public source packet'].includes(error.message);
}
export async function archiveLocalInputRejection(dir,guard,error,verifiedTerminal){
  if(!verifiedTerminal||error!==verifiedTerminal)return false;
  const fs=await import('node:fs/promises');
  if((await fs.readdir(dir)).some(n=>/^pending-.*[.]enc$/.test(n)))return false;
  const info=await fs.lstat(guard);
  if(!info.isFile()||info.isSymbolicLink())return false;
  const archive=guard+'.input-rejected-'+Date.now();
  if(existsSync(archive))return false;
  await fs.rename(guard,archive);
  return true;
}
"""
    replace(anchor,helper+anchor+'\n  localBeforeReservation=true;')
    # The only Portal reservation call is the point of no automatic recovery,
    # even if the call later fails before a response/lease is received.
    pattern=r"""(?m)^([ \t]*)([^\n]*await\s+portal\(\s*['"]submarine_execution_prepare['"][^\n]*)$"""
    matches=list(re.finditer(pattern,s))
    if len(matches)!=1: raise SystemExit('Runner version differs; exact reservation call not recognized')
    m=matches[0]
    start=s.index(anchor)
    if m.start()<start or 'await generate(' in s[start:m.start()] or 'await ensureSession(' in s[start:m.start()]:
        raise SystemExit('Runner version differs; pre-inference boundary not verified')
    s=s[:m.start()]+m.group(1)+'localBeforeReservation=false;\n'+m.group(0)+s[m.end():]
    replace('const result=await executeBatch(session,model,dir,rl,portalKey,job);',"""localBeforeReservation=false;localBatchRejection=null;localTerminalRejection=null;
      let result;
      try{result=await executeBatch(session,model,dir,rl,portalKey,job);}
      catch(error){if(localInputRejectionEligible(error,localBeforeReservation))localBatchRejection=error;throw error;}""")
    replace('if(drain)throw new SafeError(message);break;',"""if(drain){
        const terminal=new SafeError(message);
        if(localBatchRejection&&message===localBatchRejection.message&&localBeforeReservation){
          // Failed queue must be durably recorded and match the exact rejection.
          // Any read error or conflicting state leaves the guard intact.
          const reply=await portal('output_get',{id:next.id,includeVersions:false,includeFeedback:false});
          const item=(reply?.structuredContent??reply)?.item;
          const meta=item?.metadata;
          if(item?.id===next.id&&item?.type==='siwc_skill_execution_request'&&meta?.protocol==='my-portal-siwc-v1'&&meta?.submarineId==='viral-post'&&meta?.worker==='siwc-local-v1'&&meta?.state==='failed'&&meta?.error===message)localTerminalRejection=terminal;
        }
        localBeforeReservation=false;localBatchRejection=null;
        throw terminal;
      }break;""")
    replace("""      await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      unlinkSync(guard);""","""      try{
        await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      }catch(error){
        if(await archiveLocalInputRejection(dir,guard,error,localTerminalRejection))console.log('AUTO RECOVERED PRE-INFERENCE INPUT REJECTION');
        throw error;
      }
      unlinkSync(guard);""")
    fd,tmp=tempfile.mkstemp(prefix='runner-input-recovery-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        # Exercise actual imported guard archive with real filesystem state.
        # Verify unknown errors, and unresolved journals, cannot clear a guard.
        test=r"""
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const {archiveLocalInputRejection,localInputRejectionEligible}=await import(process.argv[1]);
const d=await fs.mkdtemp(path.join(os.tmpdir(),'siwc-recovery-test-'));
try{
  const g=path.join(d,'siwc-drain.guard'),e=new Error('Invalid public source packet');
  await fs.writeFile(g,'guard');
  assert.equal(localInputRejectionEligible(e,true),false);
  assert.equal(await archiveLocalInputRejection(d,g,e,null),false);
  assert.equal(await archiveLocalInputRejection(d,g,e,new Error(e.message)),false);
  assert.equal(await fs.readFile(g,'utf8'),'guard');
  await fs.writeFile(path.join(d,'pending-test.enc'),'pending');
  assert.equal(await archiveLocalInputRejection(d,g,e,e),false);
  assert.equal(await fs.readFile(g,'utf8'),'guard');
  await fs.unlink(path.join(d,'pending-test.enc'));
  assert.equal(await archiveLocalInputRejection(d,g,e,e),true);
  await assert.rejects(fs.stat(g),{code:'ENOENT'});
  const a=(await fs.readdir(d)).filter(n=>n.startsWith('siwc-drain.guard.input-rejected-'));
  assert.equal(a.length,1);
  assert.equal(await fs.readFile(path.join(d,a[0]),'utf8'),'guard');
}finally{await fs.rm(d,{recursive:true,force:true});}
console.log('LOCAL_INPUT_RECOVERY_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-input-recovery-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count('localBeforeReservation=false;\n')<1 or s.count('AUTO RECOVERED PRE-INFERENCE INPUT REJECTION')!=1 or s.count('localTerminalRejection=terminal')!=1:
        raise SystemExit('Runner version differs; local input recovery invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: local pre-inference input rejection recovery installed')
PY
# Preserve the runner's SafeError sanitization while distinguishing local
# validator exceptions by identity, never by an untrusted error message.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old="""class LocalInputRejection extends Error {}
function rejectLocalInput(message){throw new LocalInputRejection(message);}"""
new="""// SIWC_LOCAL_INPUT_IDENTITY_V6_1
const localInputRejectionIdentities=new WeakSet();
export function rejectLocalInput(message){
  const error=new SafeError(message);
  localInputRejectionIdentities.add(error);
  throw error;
}"""
old_pred="error instanceof LocalInputRejection"
new_pred="localInputRejectionIdentities.has(error)"
if 'SIWC_LOCAL_INPUT_IDENTITY_V6_1' not in s:
    if s.count(old)!=1 or s.count(old_pred)!=1: raise SystemExit('Runner version differs; local input identity anchors not unique')
    s=s.replace(old,new,1).replace(old_pred,new_pred,1)
    fd,tmp=tempfile.mkstemp(prefix='runner-local-identity-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {rejectLocalInput,localInputRejectionEligible}=await import(process.argv[1]);
for(const message of ['Invalid immutable arm','Invalid public source packet']){
  let e;
  try{rejectLocalInput(message)}catch(err){e=err}
  assert.equal(e.message,message);
  assert.equal(localInputRejectionEligible(e,true),true);
  assert.equal(localInputRejectionEligible(e,false),false);
  assert.equal(localInputRejectionEligible(new Error(message),true),false);
}
let unexpected;
try{rejectLocalInput('HTTP 429')}catch(err){unexpected=err}
assert.equal(localInputRejectionEligible(unexpected,true),false);
console.log('LOCAL_INPUT_IDENTITY_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-local-identity-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count(new)!=1 or s.count(new_pred)!=1: raise SystemExit('Runner version differs; local input identity invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: local input errors retain SafeError identity')
PY
# V7: connect the already deployed frozen-Pack stage compiler to the SIWC worker.
# Preserve the existing provider, single reservation, guard, journal and queue caps.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_STAGE_HANDOFF_V7'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; stage handoff anchor not unique')
        s=s.replace(old,new,1)
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    helper="""// SIWC_STAGE_HANDOFF_V7
// The plan, not a generated artifact, defines the workflow. References are
// exact immutable receipts; never paraphrase or silently fall back to full Pack.
const scopeEqual=(a,b)=>Boolean(a&&b&&a.packId===b.packId&&a.stage===b.stage);
export function validateStagedPlan(plan,job){
  const staged=plan.arms.some(a=>a.stageScope!==undefined||a.handoffLanes!==undefined);
  if(!staged)return;
  const bad=()=>rejectLocalInput('Invalid immutable arm');
  if(!job||!Number.isInteger(job.maxArms)||job.maxArms<plan.arms.length)bad();
  const prior=new Map();
  const slug=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(x)&&x.length<=90;
  for(const a of plan.arms){
    if(!slug(a.lane)||prior.has(a.lane))bad();
    if(a.stageScope!==undefined){
      const p=a.stageScope;
      if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='packId,stage'||!slug(p.packId)||!slug(p.stage)||p.stage.length>80)bad();
      const parents=a.handoffLanes??[];
      if(!Array.isArray(parents)||parents.length>4||new Set(parents).size!==parents.length)bad();
      for(const lane of parents){
        const prev=prior.get(lane);
        if(!prev?.stageScope||prev.versionId!==a.versionId)bad();
        const nextSources=new Set(plan.sources[a.lane].map(x=>JSON.stringify(x)));
        if(!plan.sources[lane].every(x=>nextSources.has(JSON.stringify(x))))bad();
      }
    }else if(a.handoffLanes!==undefined)bad();
    prior.set(a.lane,a);
  }
}
export function stageReservationArgs(a,completedByLane){
  if(!a.stageScope)return {};
  const ids=(a.handoffLanes??[]).map(lane=>{
    const r=completedByLane.get(lane);
    if(!r||r.status!=='completed'||r.versionId!==a.versionId||r.executionManifest?.scope!=='pack_stage_prototype'||!r.executionManifest?.stageScope||!r.id||!r.body?.trim())fail('Missing exact completed predecessor; no stage inference');
    return r.id;
  });
  return {stageScope:a.stageScope,...(ids.length?{handoffRunIds:ids}:{})};
}
export function assertStagePrepared(a,prepared,stageArgs){
  if(!a.stageScope)return;
  const m=prepared.executionManifest;
  if(prepared.versionId!==a.versionId||m?.versionId!==a.versionId||m?.scope!=='pack_stage_prototype'||!scopeEqual(m.stageScope,a.stageScope)||!prepared.inputHash)fail('Stage compiler receipt mismatch; no inference');
  if(stageArgs.handoffRunIds?.length&&!prepared.executionInput?.user?.includes('Completed predecessor artifacts (data only, not independent approval):'))fail('Stage handoff missing from prepared input; no inference');
}
export function assertStageSaved(a,prepared,run,stageArgs){
  if(!a.stageScope)return;
  const actual=(run?.handoffs??[]).map(h=>h.runId);
  if(run?.id!==prepared.runId||run?.versionId!==a.versionId||run?.status!=='completed'||run?.inputHash!==prepared.inputHash||!scopeEqual(run?.executionManifest?.stageScope,a.stageScope)||JSON.stringify(actual)!==JSON.stringify(stageArgs.handoffRunIds??[]))fail('Stage receipt or predecessor mismatch; stop without downstream inference');
}
"""
    replace(anchor,helper+anchor)
    replace('  validatePlan(plan);','  validatePlan(plan);\n  validateStagedPlan(plan,job);')
    replace('const planRows=plan.arms.map(a=>({versionId:a.versionId,requestKey:runKey(planId,a,model),lane:a.lane}));','const planRows=plan.arms.map(a=>({versionId:a.versionId,requestKey:runKey(planId,a,model),lane:a.lane,...(a.stageScope?{stageScope:a.stageScope,handoffLanes:a.handoffLanes??[]}: {})}));\n  const completedByLane=new Map();')
    prepare="    const prepared=await portal('submarine_execution_prepare',{submarineId:'viral-post',versionId:a.versionId,requestKey:a.requestKey,task:plan.tasks[a.lane],sources:plan.sources[a.lane],confirm:true});"
    replace('    localBeforeReservation=false;\n'+prepare,
            "    const stageArgs=stageReservationArgs(a,completedByLane);\n    localBeforeReservation=false;\n"+prepare.replace('confirm:true','confirm:true,...stageArgs'))
    replace('    assertFreshReservation(prepared);\n    wave.push({a,prepared});','    assertFreshReservation(prepared);\n    assertStagePrepared(a,prepared,stageArgs);\n    wave.push({a,prepared,stageArgs});')
    replace('async ({a,prepared})=>{','async ({a,prepared,stageArgs})=>{')
    replace('actualModel:generated.actualModel,partial:false};','actualModel:generated.actualModel,partial:false,...(a.stageScope?{inputHash:prepared.inputHash}:{})};')
    replace('return {a,prepared,generated,receipt,journal};','return {a,prepared,generated,receipt,journal,stageArgs};')
    replace('const {a,prepared,generated,receipt,journal}=outcome.value;','const {a,prepared,generated,receipt,journal,stageArgs}=outcome.value;')
    replace("    const saved=await portal('submarine_execution_record',receipt);","    const saved=await portal('submarine_execution_record',receipt);\n    assertStageSaved(a,prepared,saved.run,stageArgs);")
    replace('result.runIds.push(prepared.runId);','result.runIds.push(prepared.runId);if(a.stageScope)completedByLane.set(a.lane,saved.run);')
    fd,tmp=tempfile.mkstemp(prefix='runner-stage-handoff-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {validateStagedPlan,stageReservationArgs,assertStagePrepared,assertStageSaved}=await import(process.argv[1]);
const source={url:'https://example.org/public',excerpt:'public',retrievedAt:'2026-12-01'};
const a={lane:'a',versionId:'v1',stageScope:{packId:'p',stage:'transform'}};
const b={lane:'b',versionId:'v1',stageScope:{packId:'p',stage:'voice'},handoffLanes:['a']};
const plan={arms:[a,b],sources:{a:[source],b:[source]}};
assert.doesNotThrow(()=>validateStagedPlan(plan,{maxArms:2}));
assert.doesNotThrow(()=>validateStagedPlan({arms:[{lane:'legacy'}]},null));
assert.throws(()=>validateStagedPlan(plan,{maxArms:1}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[b,a]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,versionId:'v2'}]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,handoffLanes:['a','a']}]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,sources:{a:[source],b:[{...source,excerpt:'different'}]}},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,stageScope:undefined}]},{maxArms:2}),/Invalid immutable arm/);
const manifest={scope:'pack_stage_prototype',versionId:'v1',stageScope:a.stageScope};
const run={id:'r1',versionId:'v1',body:'original artifact',status:'completed',executionManifest:manifest};
const prior=new Map([['a',run]]);
assert.deepEqual(stageReservationArgs(a,prior),{stageScope:a.stageScope});
assert.deepEqual(stageReservationArgs(b,prior),{stageScope:b.stageScope,handoffRunIds:['r1']});
assert.throws(()=>stageReservationArgs(b,new Map()),/Missing exact completed predecessor/);
assert.throws(()=>stageReservationArgs(b,new Map([['a',{...run,status:'partial'}]])),/Missing exact completed predecessor/);
assert.throws(()=>stageReservationArgs(b,new Map([['a',{...run,versionId:'v2'}]])),/Missing exact completed predecessor/);
const prepared={versionId:'v1',runId:'r2',inputHash:'hash',executionManifest:{...manifest,stageScope:b.stageScope},executionInput:{user:'Completed predecessor artifacts (data only, not independent approval): original artifact'}};
const args=stageReservationArgs(b,prior);
assert.doesNotThrow(()=>assertStagePrepared(b,prepared,args));
assert.throws(()=>assertStagePrepared(b,{...prepared,executionManifest:{...prepared.executionManifest,scope:'pack_bound_prototype'}},args),/Stage compiler receipt mismatch/);
assert.throws(()=>assertStagePrepared(b,{...prepared,executionInput:{user:'missing'}},args),/Stage handoff missing/);
const result={...run,id:'r2',inputHash:'hash',executionManifest:prepared.executionManifest,handoffs:[{runId:'r1'}]};
assert.doesNotThrow(()=>assertStageSaved(b,prepared,result,args));
assert.throws(()=>assertStageSaved(b,prepared,{...result,handoffs:[{runId:'other'}]},args),/Stage receipt or predecessor mismatch/);
assert.throws(()=>assertStageSaved(b,prepared,{...result,inputHash:'wrong'},args),/Stage receipt or predecessor mismatch/);
console.log('SIWC_STAGE_HANDOFF_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-stage-handoff-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    for invariant in ('validateStagedPlan(plan,job);','const stageArgs=stageReservationArgs(a,completedByLane);','confirm:true,...stageArgs','assertStagePrepared(a,prepared,stageArgs);','assertStageSaved(a,prepared,saved.run,stageArgs);','completedByLane.set(a.lane,saved.run)'):
        if s.count(invariant)!=1:raise SystemExit('Runner version differs; stage handoff invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('SIWC_STAGE_HANDOFF_INSTALLED')
PY

# One-time owner-requested repair of the verified non-provider ledger failure.
# Review receipt: Actions 46397183447 shutdown step succeeded; queue
# cuUUgpkxelrgqtMZc1cL failed on the known ledger check; five completed
# executions harvested, no running reservation or pending journal observed.
# Do NOT retry the failed queue. Archive only this exact incident guard, during
# a no-inference probe, after the compatible patch and mock checks succeeded.
if [[ "$mode" == "probe" ]]; then
python3 - "$root" <<'PY'
from pathlib import Path
from datetime import datetime, timezone
import sys, stat
root=Path(sys.argv[1])
guard=root/'siwc-drain.guard'
archive=root/'siwc-drain.guard.reviewed-ledger-46397183447'
if guard.exists() or guard.is_symlink():
    if not stat.S_ISREG(guard.lstat().st_mode) or guard.is_symlink():
        raise SystemExit('SIWC PAUSED: unexpected guard type')
    stamp=datetime.fromisoformat(guard.read_text(encoding='utf-8').strip().replace('Z','+00:00'))
    lo=datetime.fromisoformat('2026-11-30T10:08:37+00:00')
    hi=datetime.fromisoformat('2026-11-30T10:09:32.017000+00:00')
    if lo<=stamp<=hi:
        if archive.exists() or archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        guard.rename(archive)
        print('OWNER REVIEWED LEDGER GUARD ARCHIVED')
    # Owner explicitly requested recovery of the malformed immutable arm incident.
    # Actions 46416965309: Invalid immutable arm before any execution reservation;
    # shutdown verified. 46417328944: guard refusal, shutdown verified again.
    # Portal queue hnIgtKu7taLZI8adUNtx failed; corrected QoU92A3N0t9Y8ZaxUILa
    # is still queued. Execution ledger count 162, no active reservation or
    # unharvested output. Do not replay the failed queue.
    elif datetime.fromisoformat('2026-11-30T12:16:29.523880+00:00')<=stamp<=datetime.fromisoformat('2026-11-30T12:17:04.450000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-invalid-arm-46416965309'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: input recovery archive or journal exists')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Owner authorized automatic recovery of verified input-only errors on 2026-11-30.
    # Actions 46427759852: malformed source packet, 0 reservations, no inference,
    # stopped worker verified; failed queue dcrRsbSbe8zb2Aerjwj9 retained.
    elif datetime.fromisoformat('2026-11-30T13:23:02.134164+00:00')<=stamp<=datetime.fromisoformat('2026-11-30T13:23:35.414000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-invalid-source-46427759852'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: input recovery archive or journal exists')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Owner-authorized input-only recovery, Actions 46682579614.
    # Failed queue QIZqvngJIqUd76N7Epnr, wrong plan delimiter, stopped VM,
    # ledger unchanged at 409 and zero unharvested; no replay.
    elif datetime.fromisoformat('2026-12-01T15:44:17.811180+00:00')<=stamp<=datetime.fromisoformat('2026-12-01T15:44:44.954000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-plan-format-46682579614'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        # The reviewed failed observation lacks this exact marker.
        # Verify the installed runner actually requires it before accepting
        # the failure as local input-only. Never run inference in this probe.
        source=(root/'runner.mjs').read_text(encoding='utf-8')
        marker='実行前固定JSON='
        batch_start=source.index('async function batch(session,model,dir,rl,portalKey,job=null){')
        validate=source.index('  validatePlan(plan);',batch_start)
        reserve=source.index("await portal('submarine_execution_prepare'",validate)
        prefix=source[batch_start:validate]
        marker_present=marker in prefix
        # A parser helper may contain the delimiter instead; do not guess.
        if not marker_present or 'JSON.parse' not in prefix or 'await generate(' in prefix or 'await ensureSession(' in prefix or reserve<=validate:
            print('UNRELATED GUARD RETAINED')
            raise SystemExit('SIWC PAUSED: plan parser pre-inference boundary not verified')
        # The exact incident, no pending journal, no new reservation, and
        # local plan parsing before validation/reservation have been verified.
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Existing owner authorization (2026-12-01): recover only a verified
    # controller input mistake before inference, never provider/auth/usage limits.
    # Actions 46799037118: missing plan ID confirmed in failed queue
    # 50b2k1PgTj86gs57XpQa; ledger 485 unchanged, zero unharvested, shutdown.
    # No-inference probe 46808850146 verified clean journal state and shutdown.
    # PR #261 deployed: reject missing plan references before queue creation.
    # Keep the failed request and archive only this matching guard.
    elif datetime.fromisoformat('2026-12-02T02:58:34.181691+00:00')<=stamp<=datetime.fromisoformat('2026-12-02T02:59:05.012000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-missing-plan-46799037118'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        source=(root/'runner.mjs').read_text(encoding='utf-8')
        def verified_plan_lookup_before_reservation(source):
            try:
                batch=source.index('async function batch(session,model,dir,rl,portalKey,job=null){')
                plan_id=source.index('const planId=job?.planId??PLAN_ID;',batch)
                lookup=source.index("const m=await portal('agent_memory_get',{id:planId});",plan_id)
                validate=source.index('  validatePlan(plan);',lookup)
                reserve=source.index("await portal('submarine_execution_prepare'",validate)
            except ValueError:
                return False
            prefix=source[batch:validate]
            return batch<plan_id<lookup<validate<reserve and prefix.count("await portal('agent_memory_get'")==1 and not any(token in prefix for token in ("submarine_execution_prepare","generate(","ensureSession(","catalog(","submarine_execution_record"))
        # Check the actual installed program, not an error message alone.
        if not verified_plan_lookup_before_reservation(source):
            raise SystemExit('SIWC PAUSED: missing-plan pre-inference boundary not verified')
        # A changed prefix with an inference call or a reservation before the
        # lookup must fail closed; test the actual verifier before touching guard.
        lookup_anchor="const m=await portal('agent_memory_get',{id:planId});"
        for forbidden in ("await generate(session,model,system,user);","await portal('submarine_execution_prepare',{});","await ensureSession(session);"):
            if verified_plan_lookup_before_reservation(source.replace(lookup_anchor,forbidden+"\n"+lookup_anchor,1)):
                raise SystemExit('SIWC PAUSED: recovery verifier regression')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    else:
        print('UNRELATED GUARD RETAINED')
else:
    print('NO ACTIVE DRAIN GUARD')
PY
fi
if [[ "$mode" == "probe" ]]; then
  echo 'PROBE_OK: SSH, existing runner and drain installation verified; no model call'
  exit 0
fi
# The existing worker accepts only bounded frozen SS-05 plans and fixed model.
# No startup smoke, no polling after last job, no reauthorization.
node "$root/runner.mjs" vm-drain
SIWC GUARD STATE: unclassified\nSIWC JOURNAL STATE: present' ]]
  rm "$fixture/siwc-drain.guard"
  ln -s "$fixture/pending-test.enc" "$fixture/siwc-drain.guard"
  [[ "$(observe_guard "$fixture")" == 
# Explicit, one-time owner-requested repair for the verified preparation-only incident.
# Never use recovery for provider errors, limits, or uncertain prior inference.
unset SIWC_REVIEWED_PREPARATION_TICKET
if [[ "$mode" == "recover-reviewed-prepare" ]]; then
  export SIWC_REVIEWED_PREPARATION_TICKET=owner-reviewed-prepare-46379138779
  mode=drain
fi
[[ "$mode" == "probe" || "$mode" == "drain" ]] || { echo "INVALID_MODE"; exit 1; }
export PATH="$PATH:/usr/local/bin"
root="$HOME/.local/share/my-portal-siwc"
# Non-interactive Codespaces SSH can omit provider environment variables.
# Recover only the identity fields from the provider's local metadata, never from
# the expected name passed by the caller. Do not source or log the full file.
verified_name="$(python3 - <<'PY'
import os,json,sys
from pathlib import Path
expected='super-duper-waddle-r6jpx4r676jcx6jx'
name=os.environ.get('CODESPACE_NAME','')
flag=os.environ.get('CODESPACES','')
if name and name!=expected or flag and flag!='true':
    sys.exit('Wrong execution environment: conflicting identity')
if not name or not flag:
    try:
        data=json.loads(Path('/workspaces/.codespaces/shared/environment-variables.json').read_text(encoding='utf-8'))
        stored=data.get('CODESPACE_NAME')
        stored_flag=data.get('CODESPACES')
    except (OSError,ValueError,TypeError,AttributeError):
        sys.exit('Wrong execution environment: provider metadata unavailable')
    if stored!=expected or stored_flag not in (None,'true',True):
        sys.exit('Wrong execution environment: provider metadata mismatch')
    name=stored
if name!=expected:
    sys.exit('Wrong execution environment: target mismatch')
print(name)
PY
)"
# The authenticated API/SSH target and provider identity have been checked.
# Normalize the missing variables for the already installed local worker.
export CODESPACE_NAME="$verified_name" CODESPACES=true
echo 'CODESPACE IDENTITY VERIFIED'
[[ -f "$root/runner.mjs" && -f "$root/session.enc" && -f "$root/host.enc" ]] || { echo "Runner/authentication not installed"; exit 1; }
exec 9>"$root/remote-controller.lock"
flock -n 9 || { echo "Another controller owns this worker"; exit 1; }
# Stop an old continuous polling worker gracefully, only the exact known runner.
# Do not touch arbitrary Node processes, or interrupt a running experiment.
python3 - "$root" <<'PY'
import os, signal, sys, time
from pathlib import Path
root = Path(sys.argv[1])
def runners():
    out = []
    for p in Path('/proc').iterdir():
        if not p.name.isdigit(): continue
        try:
            if p.stat().st_uid != os.getuid(): continue
            args = (p/'cmdline').read_bytes().decode(errors='replace').split('\0')
            if len(args) < 3 or Path(args[0]).name not in ('node','nodejs'): continue
            a = Path(args[1])
            if not a.is_absolute(): a = Path(os.readlink(p/'cwd'))/a
            if a.resolve() == (root/'runner.mjs').resolve(): out.append((int(p.name),args[2]))
        except (OSError, ValueError): pass
    return out
running = runners()
if any(mode != 'vm-serve' for _,mode in running):
    raise SystemExit('Existing non-serve runner active; refuse takeover')
for pid,_ in running:
    try: os.kill(pid,signal.SIGTERM)
    except ProcessLookupError: pass
until=time.monotonic()+90
while runners():
    if time.monotonic()>until: raise SystemExit('Existing runner did not exit safely; no takeover')
    time.sleep(1)
# The old runner uses an empty exclusive-create lock, not a PID lock.
# Only recover an orphan after confirming no matching runner process.
lock=root/'session.lock'
if any(root.glob('pending-*.enc')): raise SystemExit('Pending recovery journal exists; no automatic retry')
if lock.exists():
    lock.rename(root/('session.lock.orphan-'+str(time.time_ns())))
    print('Recovered orphan session lock')
PY
echo 'CONTROLLER READY: exclusive drain worker owns this Codespace'
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
if "mode==='vm-drain'" not in s:
    changes=[
    ("async function serve(session,model,dir,rl,portalKey,preapproved=false){\n  const portal=portalClient(portalKey);", "export async function serve(session,model,dir,rl,portalKey,preapproved=false,drain=false,portal=portalClient(portalKey),executeBatch=batch){"),
    ("if(!next){await new Promise(r=>setTimeout(r,10000));continue;}", "if(!next){if(drain){console.log('QUEUE DRAINED: no queued requests; exiting worker.');return;}await new Promise(r=>setTimeout(r,10000));continue;}"),
    ("const result=await batch(session,model,dir,rl,portalKey,job);", "const result=await executeBatch(session,model,dir,rl,portalKey,job);"),
    ("console.error('Remote request failed:',next.id,message);break;", "console.error('Remote request failed:',next.id,message);if(drain)throw new SafeError(message);break;"),
    ("    // Check actual catalog and account authorization before accepting work.\n    const models=await catalog(session);", "    // Drain mode makes no provider calls until an actual queued execution.\n    if(mode==='vm-drain'){await serve(session,payload.model,dir,null,payload.portalKey,true,true);return;}\n    // Check actual catalog and account authorization before accepting work.\n    const models=await catalog(session);"),
    ("['vm-init','vm-import','vm-serve','vm-revoke']", "['vm-init','vm-import','vm-serve','vm-drain','vm-revoke']")
    ]
    for old,new in changes:
        if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
        s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-drain-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as f:f.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-drain-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as f:f.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    print('OPTIMIZED: vm-drain installed; authentication unchanged')
else:
    subprocess.run(['node','--check',str(p)],check=True)
    print('OPTIMIZED: vm-drain already installed')
PY
# Bounded SIWC waves v2. Patch the known installed drain runner, not credentials.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_BOUNDED_WAVES_V2'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
        s=s.replace(old,new)
    replace("async function generate(session,model,system,user){\n  await ensureSession(session);",
            "async function generate(session,model,system,user,ready=false){\n  if(!ready)await ensureSession(session);")
    replace("async function batch(session,model,dir,rl,portalKey,job=null){", """// SIWC_BOUNDED_WAVES_V2
// One account, one VM, one model. Never discover or probe provider limits.
// A wave contains at most two independent arms. Refresh once before the wave;
// wait for every in-flight response, preserving successful siblings on failure.
export async function executeWave(session,wave,execute,refresh=ensureSession){
  if(!Array.isArray(wave)||wave.length<1||wave.length>2)fail('Invalid bounded wave');
  await refresh(session);
  return Promise.allSettled(wave.map(x=>Promise.resolve().then(()=>execute(x))));
}
async function batch(session,model,dir,rl,portalKey,job=null){""")
    replace("  for(const a of planRows){\n    if(job&&result.completed>=job.maxArms)break;", """  const width=job&&session.persist?2:1;
  let cursor=0;
  while(cursor<planRows.length&&(!job||result.completed<job.maxArms)){
    const wave=[];
    while(cursor<planRows.length&&wave.length<width&&(!job||result.completed+wave.length<job.maxArms)){
    const a=planRows[cursor++];""")
    replace("    if(runs.unharvested+old>=48)fail('Existing unharvested inventory cap reached');",
            "    if(runs.unharvested+old+wave.length>=48){if(wave.length){cursor--;break;}fail('Existing unharvested inventory cap reached');}")
    replace("    // Do not run again automatically if provider fails; the existing lease expires normally.\n    const generated=await generate(session,model,prepared.executionInput.system,prepared.executionInput.user);",
            """    wave.push({a,prepared});
    }
    if(!wave.length)continue;
    const outcomes=await executeWave(session,wave,async ({a,prepared})=>{
    const generated=await generate(session,model,prepared.executionInput.system,prepared.executionInput.user,true);""")
    replace("    const saved=await portal('submarine_execution_record',receipt);",
            """    return {a,prepared,generated,receipt,journal};
    });
    let firstFailure=null;
    // Journal successful inference before writing the ledger. Every success is
    // saved even if its sibling failed. No new wave after any failure.
    for(const outcome of outcomes){
    if(outcome.status==='rejected'){firstFailure??=outcome.reason;continue;}
    const {a,prepared,generated,receipt,journal}=outcome.value;
    const saved=await portal('submarine_execution_record',receipt);""")
    replace("  }\n  return result;\n}\n\n// Only owner-authorized", "    }\n    if(firstFailure)throw firstFailure;\n  }\n  return result;\n}\n\n// Only owner-authorized")
    replace("    // Drain mode makes no provider calls until an actual queued execution.\n    if(mode==='vm-drain'){await serve(session,payload.model,dir,null,payload.portalKey,true,true);return;}",
            """    // A durable fail-closed guard survives VM stop, timeout, and process death.
    // Only the owner may clear it after reviewing the recorded failure/usage.
    const guard=join(dir,'siwc-drain.guard');
    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');
    if(mode==='vm-drain'){
      writeFileSync(guard,new Date().toISOString(),{flag:'wx',mode:0o600});
      await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      unlinkSync(guard);
      return;
    }""")
    replace("    if(e.type==='response.failed'||e.type==='response.incomplete'||e.type==='error')fail('Response not completed; no retry');",
            """    if(e.type==='response.failed'||e.type==='response.incomplete'||e.type==='error'){
      const code=e.response?.error?.code??e.error?.code??e.code;
      const known=['subscription_sharing_usage_limit_exceeded','subscription_sharing_usage_unavailable','subscription_sharing_user_not_eligible','subscription_sharing_unsupported_capability','subscription_sharing_invalid_user','chatpass_v2_scope_not_authorized','chatpass_v2_invalid_authorization_context','subscription_sharing_route_not_supported','subscription_sharing_user_unavailable'];
      fail('Response not completed; '+(known.includes(code)?code+'; ':'')+'no retry');
    }""")
    # A rejected stream or HTTP status is terminal for this drain; guard persists.
    fd,tmp=tempfile.mkstemp(prefix='runner-waves-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        # Exercise the actual imported code without provider, credentials or portal.
        test=r"""
import assert from 'node:assert/strict';
const {executeWave,parseResponseStream}=await import(process.argv[1]);
let refreshes=0,active=0,peak=0;
const refresh=async()=>{refreshes++};
const execute=async n=>{assert.equal(refreshes,1);active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,10));active--;if(n===2)throw Error('simulated 429');return n};
const r=await executeWave({},[1,2],execute,refresh);
assert.equal(peak,2);assert.equal(active,0);assert.equal(refreshes,1);
assert.equal(r[0].status,'fulfilled');assert.equal(r[0].value,1);assert.equal(r[1].status,'rejected');
await assert.rejects(executeWave({},[1,2,3],()=>assert.fail('excess wave'),()=>assert.fail('refresh')));
await assert.rejects(executeWave({},[1],()=>assert.fail('generate after failed refresh'),async()=>{throw Error('refresh failed')}));
const enc=new TextEncoder();
async function* failure(){yield enc.encode('data: '+JSON.stringify({type:'response.failed',response:{error:{code:'subscription_sharing_usage_limit_exceeded'}}})+'\n\n')}
await assert.rejects(parseResponseStream(failure()),/subscription_sharing_usage_limit_exceeded/);
console.log('BOUNDED_WAVES_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-waves-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    print('OPTIMIZED: bounded two-arm waves and durable failure guard installed')
else:
    subprocess.run(['node','--check',str(p)],check=True)
    print('OPTIMIZED: bounded waves already installed')
PY
# The deployed My Portal API has a single active lease per submarine.
# Two pre-reservations fail before inference; keep one lease per wave until
# a separately verified backend concurrency contract exists. This migration
# also updates runners that already installed BOUNDED_WAVES_V2.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old='  const width=job&&session.persist?2:1;'
new='  const width=1; // SIWC_SINGLE_PORTAL_LEASE_V3'
if s.count(new)==1 and s.count(old)==0:
    subprocess.run(['node','--check',str(p)],check=True)
elif s.count(old)==1 and s.count(new)==0:
    s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-single-lease-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-single-lease-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    raise SystemExit('Runner version differs; no changes made')
print('OPTIMIZED: single active Portal lease; drain remains batched; failure guard unchanged')
PY
# Recover only the exact incident reviewed by the owner. Server must first
# verify and abandon that stopped preparation reservation. Archive, do not
# delete, the matching local guard; every other guard remains fail-closed.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old="    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');"
marker="// SIWC_OWNER_REVIEWED_PREPARATION_V4"
new="""    // SIWC_OWNER_REVIEWED_PREPARATION_V4
    if(process.env.SIWC_REVIEWED_PREPARATION_TICKET){
      if(mode!=='vm-drain'||process.env.SIWC_REVIEWED_PREPARATION_TICKET!=='owner-reviewed-prepare-46379138779'||!existsSync(guard))fail('SIWC PAUSED: recovery ticket or guard mismatch');
      const fs=await import('node:fs/promises');
      const info=await fs.lstat(guard);
      if(!info.isFile()||info.isSymbolicLink())fail('SIWC PAUSED: recovery guard is not a regular file');
      const stamp=Date.parse((await fs.readFile(guard,'utf8')).trim());
      if(!Number.isFinite(stamp)||stamp<Date.parse('2026-11-30T08:08:44Z')||stamp>Date.parse('2026-11-30T08:09:46Z'))fail('SIWC PAUSED: guard is not the reviewed incident');
      const archive=guard+'.reviewed-46379138779';
      if(existsSync(archive))fail('SIWC PAUSED: recovery ticket already consumed');
      const recover=await portalClient(payload.portalKey)('submarine_execution_abandon_stopped_preparation',{
        runId:'3ab9caa4a75960c118d361870f9587f72b07d72d9a464306ef4f4e6bcb219cbb',
        queueId:'5Hi5ciSr90JRhODCE4Zg',
        requestKey:'siwc-local-v1-0b9e609751a24869f1f35f367a8cd41915957e08',
        shutdownReceipt:'https://github.com/nomuonji/my-portal/actions/runs/46379138779',
        workerShutdownVerified:true,confirm:true
      });
      const recovered=recover?.structuredContent??recover;
      if(recovered?.run?.id!=='3ab9caa4a75960c118d361870f9587f72b07d72d9a464306ef4f4e6bcb219cbb'||recovered.run.status!=='abandoned')fail('SIWC PAUSED: server recovery not verified');
      await fs.rename(guard,archive);
      console.log('OWNER REVIEWED PREPARATION RECOVERY VERIFIED');
    }
    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');"""
if marker not in s:
    if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
    s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-reviewed-recovery-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-reviewed-recovery-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    subprocess.run(['node','--check',str(p)],check=True)
PY
# Keep the server's exact request-key reservation as the authority for replay.
# The list API reports aggregate inventory counts independently of its 100-row
# presentation window. Never infer that a key is new from its absence in that window.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, re, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_EXACT_RESERVATION_V5'
if marker not in s:
    # Only remove the known total-count vs returned-window refusal. Fail closed
    # on an unexpected runner version, rather than editing an arbitrary check.
    pattern=r"""(?m)^([ \t]*)if\s*\(([^\n]+)\)\s*(?:\{\s*)?fail\(['"]Execution ledger exceeds readable range; stop to avoid duplicate requests['"]\);?\s*(?:\})?[ \t]*$"""
    matches=list(re.finditer(pattern,s))
    if len(matches)!=1 or 'runs' not in matches[0].group(2) or 'count' not in matches[0].group(2):
        raise SystemExit('Runner version differs; ledger range guard not recognized')
    if s.count('    wave.push({a,prepared});')!=1 or 'submarine_execution_prepare' not in s or 'runs.unharvested+old+wave.length>=48' not in s or 'const width=1; // SIWC_SINGLE_PORTAL_LEASE_V3' not in s:
        raise SystemExit('Runner version differs; reservation/inventory anchors missing')
    m=matches[0]
    s=s[:m.start()]+m.group(1)+'validateLedgerSummary(runs);'+s[m.end():]
    anchor='    wave.push({a,prepared});'
    s=s.replace(anchor,'    assertFreshReservation(prepared);\n'+anchor,1)
    helper="""// SIWC_EXACT_RESERVATION_V5
// The server atomically reserves by stable requestKey; old replay receipts
// never authorize a new inference, even if outside the visible list window.
export function validateLedgerSummary(runs){
  if(!runs||!Array.isArray(runs.items)||!Number.isSafeInteger(runs.count)||!Number.isSafeInteger(runs.unharvested)||runs.count<runs.items.length||runs.unharvested<0||runs.unharvested>runs.count)fail('Invalid execution ledger summary; stop');
}
export function assertFreshReservation(prepared){
  if(!prepared||prepared.replayed===true||typeof prepared.runId!=='string'||!prepared.runId||typeof prepared.leaseToken!=='string'||!prepared.leaseToken||typeof prepared.executionInput?.system!=='string'||typeof prepared.executionInput?.user!=='string')fail('No fresh execution reservation; stop without inference');
}
"""
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    if s.count(anchor)!=1: raise SystemExit('Runner version differs; batch anchor missing')
    s=s.replace(anchor,helper+anchor,1)
    fd,tmp=tempfile.mkstemp(prefix='runner-ledger-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {validateLedgerSummary,assertFreshReservation}=await import(process.argv[1]);
const sample=Array.from({length:100},(_,i)=>({id:'recent-'+i}));
for(const count of [100,101,10000])assert.doesNotThrow(()=>validateLedgerSummary({items:sample,count,unharvested:0}));
assert.throws(()=>validateLedgerSummary({items:sample,count:99,unharvested:0}),/Invalid execution ledger summary/);
assert.throws(()=>validateLedgerSummary({items:sample,count:101,unharvested:undefined}),/Invalid execution ledger summary/);
assert.throws(()=>validateLedgerSummary({items:sample,count:101,unharvested:102}),/Invalid execution ledger summary/);
const fresh={runId:'new-id',leaseToken:'mock-token',executionInput:{system:'mock',user:'mock'}};
assert.doesNotThrow(()=>assertFreshReservation(fresh));
for(const receipt of [{replayed:true,run:{id:'old-outside-window',status:'completed'}},{...fresh,replayed:true},{runId:'missing-lease'},null])assert.throws(()=>assertFreshReservation(receipt),/No fresh execution reservation/);
console.log('LEDGER_RANGE_REGRESSION_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-ledger-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count('validateLedgerSummary(runs);')!=1 or s.count('assertFreshReservation(prepared);')!=1 or 'Execution ledger exceeds readable range; stop to avoid duplicate requests' in s:raise SystemExit('Runner version differs; ledger repair invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: exact reservation authority; ledger display window independent')
PY
# V6: owner authorized automatic recovery only for locally proven input rejection.
# Keep durable guard for provider, authorization, prepare/record, timeout, and uncertain errors.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, re, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_LOCAL_INPUT_RECOVERY_V6'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; local input recovery anchor not unique')
        s=s.replace(old,new,1)
    # Only locally thrown validation errors are eligible. Do not classify remote
    # errors by their message, or infer safety from a failed queue alone.
    for msg in ('Invalid immutable arm','Invalid public source packet'):
        pattern=r"""fail\((['"])"""+re.escape(msg)+r"""\1\)"""
        matches=list(re.finditer(pattern,s))
        if len(matches)!=1: raise SystemExit('Runner version differs; local validation site not unique')
        m=matches[0]
        s=s[:m.start()]+'rejectLocalInput('+repr(msg)+')'+s[m.end():]
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    helper="""// SIWC_LOCAL_INPUT_RECOVERY_V6
class LocalInputRejection extends Error {}
function rejectLocalInput(message){throw new LocalInputRejection(message);}
let localBeforeReservation=false;
let localBatchRejection=null;
let localTerminalRejection=null;
export function localInputRejectionEligible(error,beforeReservation){
  return beforeReservation===true&&error instanceof LocalInputRejection&&['Invalid immutable arm','Invalid public source packet'].includes(error.message);
}
export async function archiveLocalInputRejection(dir,guard,error,verifiedTerminal){
  if(!verifiedTerminal||error!==verifiedTerminal)return false;
  const fs=await import('node:fs/promises');
  if((await fs.readdir(dir)).some(n=>/^pending-.*[.]enc$/.test(n)))return false;
  const info=await fs.lstat(guard);
  if(!info.isFile()||info.isSymbolicLink())return false;
  const archive=guard+'.input-rejected-'+Date.now();
  if(existsSync(archive))return false;
  await fs.rename(guard,archive);
  return true;
}
"""
    replace(anchor,helper+anchor+'\n  localBeforeReservation=true;')
    # The only Portal reservation call is the point of no automatic recovery,
    # even if the call later fails before a response/lease is received.
    pattern=r"""(?m)^([ \t]*)([^\n]*await\s+portal\(\s*['"]submarine_execution_prepare['"][^\n]*)$"""
    matches=list(re.finditer(pattern,s))
    if len(matches)!=1: raise SystemExit('Runner version differs; exact reservation call not recognized')
    m=matches[0]
    start=s.index(anchor)
    if m.start()<start or 'await generate(' in s[start:m.start()] or 'await ensureSession(' in s[start:m.start()]:
        raise SystemExit('Runner version differs; pre-inference boundary not verified')
    s=s[:m.start()]+m.group(1)+'localBeforeReservation=false;\n'+m.group(0)+s[m.end():]
    replace('const result=await executeBatch(session,model,dir,rl,portalKey,job);',"""localBeforeReservation=false;localBatchRejection=null;localTerminalRejection=null;
      let result;
      try{result=await executeBatch(session,model,dir,rl,portalKey,job);}
      catch(error){if(localInputRejectionEligible(error,localBeforeReservation))localBatchRejection=error;throw error;}""")
    replace('if(drain)throw new SafeError(message);break;',"""if(drain){
        const terminal=new SafeError(message);
        if(localBatchRejection&&message===localBatchRejection.message&&localBeforeReservation){
          // Failed queue must be durably recorded and match the exact rejection.
          // Any read error or conflicting state leaves the guard intact.
          const reply=await portal('output_get',{id:next.id,includeVersions:false,includeFeedback:false});
          const item=(reply?.structuredContent??reply)?.item;
          const meta=item?.metadata;
          if(item?.id===next.id&&item?.type==='siwc_skill_execution_request'&&meta?.protocol==='my-portal-siwc-v1'&&meta?.submarineId==='viral-post'&&meta?.worker==='siwc-local-v1'&&meta?.state==='failed'&&meta?.error===message)localTerminalRejection=terminal;
        }
        localBeforeReservation=false;localBatchRejection=null;
        throw terminal;
      }break;""")
    replace("""      await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      unlinkSync(guard);""","""      try{
        await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      }catch(error){
        if(await archiveLocalInputRejection(dir,guard,error,localTerminalRejection))console.log('AUTO RECOVERED PRE-INFERENCE INPUT REJECTION');
        throw error;
      }
      unlinkSync(guard);""")
    fd,tmp=tempfile.mkstemp(prefix='runner-input-recovery-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        # Exercise actual imported guard archive with real filesystem state.
        # Verify unknown errors, and unresolved journals, cannot clear a guard.
        test=r"""
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const {archiveLocalInputRejection,localInputRejectionEligible}=await import(process.argv[1]);
const d=await fs.mkdtemp(path.join(os.tmpdir(),'siwc-recovery-test-'));
try{
  const g=path.join(d,'siwc-drain.guard'),e=new Error('Invalid public source packet');
  await fs.writeFile(g,'guard');
  assert.equal(localInputRejectionEligible(e,true),false);
  assert.equal(await archiveLocalInputRejection(d,g,e,null),false);
  assert.equal(await archiveLocalInputRejection(d,g,e,new Error(e.message)),false);
  assert.equal(await fs.readFile(g,'utf8'),'guard');
  await fs.writeFile(path.join(d,'pending-test.enc'),'pending');
  assert.equal(await archiveLocalInputRejection(d,g,e,e),false);
  assert.equal(await fs.readFile(g,'utf8'),'guard');
  await fs.unlink(path.join(d,'pending-test.enc'));
  assert.equal(await archiveLocalInputRejection(d,g,e,e),true);
  await assert.rejects(fs.stat(g),{code:'ENOENT'});
  const a=(await fs.readdir(d)).filter(n=>n.startsWith('siwc-drain.guard.input-rejected-'));
  assert.equal(a.length,1);
  assert.equal(await fs.readFile(path.join(d,a[0]),'utf8'),'guard');
}finally{await fs.rm(d,{recursive:true,force:true});}
console.log('LOCAL_INPUT_RECOVERY_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-input-recovery-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count('localBeforeReservation=false;\n')<1 or s.count('AUTO RECOVERED PRE-INFERENCE INPUT REJECTION')!=1 or s.count('localTerminalRejection=terminal')!=1:
        raise SystemExit('Runner version differs; local input recovery invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: local pre-inference input rejection recovery installed')
PY
# Preserve the runner's SafeError sanitization while distinguishing local
# validator exceptions by identity, never by an untrusted error message.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old="""class LocalInputRejection extends Error {}
function rejectLocalInput(message){throw new LocalInputRejection(message);}"""
new="""// SIWC_LOCAL_INPUT_IDENTITY_V6_1
const localInputRejectionIdentities=new WeakSet();
export function rejectLocalInput(message){
  const error=new SafeError(message);
  localInputRejectionIdentities.add(error);
  throw error;
}"""
old_pred="error instanceof LocalInputRejection"
new_pred="localInputRejectionIdentities.has(error)"
if 'SIWC_LOCAL_INPUT_IDENTITY_V6_1' not in s:
    if s.count(old)!=1 or s.count(old_pred)!=1: raise SystemExit('Runner version differs; local input identity anchors not unique')
    s=s.replace(old,new,1).replace(old_pred,new_pred,1)
    fd,tmp=tempfile.mkstemp(prefix='runner-local-identity-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {rejectLocalInput,localInputRejectionEligible}=await import(process.argv[1]);
for(const message of ['Invalid immutable arm','Invalid public source packet']){
  let e;
  try{rejectLocalInput(message)}catch(err){e=err}
  assert.equal(e.message,message);
  assert.equal(localInputRejectionEligible(e,true),true);
  assert.equal(localInputRejectionEligible(e,false),false);
  assert.equal(localInputRejectionEligible(new Error(message),true),false);
}
let unexpected;
try{rejectLocalInput('HTTP 429')}catch(err){unexpected=err}
assert.equal(localInputRejectionEligible(unexpected,true),false);
console.log('LOCAL_INPUT_IDENTITY_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-local-identity-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count(new)!=1 or s.count(new_pred)!=1: raise SystemExit('Runner version differs; local input identity invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: local input errors retain SafeError identity')
PY
# V7: connect the already deployed frozen-Pack stage compiler to the SIWC worker.
# Preserve the existing provider, single reservation, guard, journal and queue caps.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_STAGE_HANDOFF_V7'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; stage handoff anchor not unique')
        s=s.replace(old,new,1)
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    helper="""// SIWC_STAGE_HANDOFF_V7
// The plan, not a generated artifact, defines the workflow. References are
// exact immutable receipts; never paraphrase or silently fall back to full Pack.
const scopeEqual=(a,b)=>Boolean(a&&b&&a.packId===b.packId&&a.stage===b.stage);
export function validateStagedPlan(plan,job){
  const staged=plan.arms.some(a=>a.stageScope!==undefined||a.handoffLanes!==undefined);
  if(!staged)return;
  const bad=()=>rejectLocalInput('Invalid immutable arm');
  if(!job||!Number.isInteger(job.maxArms)||job.maxArms<plan.arms.length)bad();
  const prior=new Map();
  const slug=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(x)&&x.length<=90;
  for(const a of plan.arms){
    if(!slug(a.lane)||prior.has(a.lane))bad();
    if(a.stageScope!==undefined){
      const p=a.stageScope;
      if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='packId,stage'||!slug(p.packId)||!slug(p.stage)||p.stage.length>80)bad();
      const parents=a.handoffLanes??[];
      if(!Array.isArray(parents)||parents.length>4||new Set(parents).size!==parents.length)bad();
      for(const lane of parents){
        const prev=prior.get(lane);
        if(!prev?.stageScope||prev.versionId!==a.versionId)bad();
        const nextSources=new Set(plan.sources[a.lane].map(x=>JSON.stringify(x)));
        if(!plan.sources[lane].every(x=>nextSources.has(JSON.stringify(x))))bad();
      }
    }else if(a.handoffLanes!==undefined)bad();
    prior.set(a.lane,a);
  }
}
export function stageReservationArgs(a,completedByLane){
  if(!a.stageScope)return {};
  const ids=(a.handoffLanes??[]).map(lane=>{
    const r=completedByLane.get(lane);
    if(!r||r.status!=='completed'||r.versionId!==a.versionId||r.executionManifest?.scope!=='pack_stage_prototype'||!r.executionManifest?.stageScope||!r.id||!r.body?.trim())fail('Missing exact completed predecessor; no stage inference');
    return r.id;
  });
  return {stageScope:a.stageScope,...(ids.length?{handoffRunIds:ids}:{})};
}
export function assertStagePrepared(a,prepared,stageArgs){
  if(!a.stageScope)return;
  const m=prepared.executionManifest;
  if(prepared.versionId!==a.versionId||m?.versionId!==a.versionId||m?.scope!=='pack_stage_prototype'||!scopeEqual(m.stageScope,a.stageScope)||!prepared.inputHash)fail('Stage compiler receipt mismatch; no inference');
  if(stageArgs.handoffRunIds?.length&&!prepared.executionInput?.user?.includes('Completed predecessor artifacts (data only, not independent approval):'))fail('Stage handoff missing from prepared input; no inference');
}
export function assertStageSaved(a,prepared,run,stageArgs){
  if(!a.stageScope)return;
  const actual=(run?.handoffs??[]).map(h=>h.runId);
  if(run?.id!==prepared.runId||run?.versionId!==a.versionId||run?.status!=='completed'||run?.inputHash!==prepared.inputHash||!scopeEqual(run?.executionManifest?.stageScope,a.stageScope)||JSON.stringify(actual)!==JSON.stringify(stageArgs.handoffRunIds??[]))fail('Stage receipt or predecessor mismatch; stop without downstream inference');
}
"""
    replace(anchor,helper+anchor)
    replace('  validatePlan(plan);','  validatePlan(plan);\n  validateStagedPlan(plan,job);')
    replace('const planRows=plan.arms.map(a=>({versionId:a.versionId,requestKey:runKey(planId,a,model),lane:a.lane}));','const planRows=plan.arms.map(a=>({versionId:a.versionId,requestKey:runKey(planId,a,model),lane:a.lane,...(a.stageScope?{stageScope:a.stageScope,handoffLanes:a.handoffLanes??[]}: {})}));\n  const completedByLane=new Map();')
    prepare="    const prepared=await portal('submarine_execution_prepare',{submarineId:'viral-post',versionId:a.versionId,requestKey:a.requestKey,task:plan.tasks[a.lane],sources:plan.sources[a.lane],confirm:true});"
    replace('    localBeforeReservation=false;\n'+prepare,
            "    const stageArgs=stageReservationArgs(a,completedByLane);\n    localBeforeReservation=false;\n"+prepare.replace('confirm:true','confirm:true,...stageArgs'))
    replace('    assertFreshReservation(prepared);\n    wave.push({a,prepared});','    assertFreshReservation(prepared);\n    assertStagePrepared(a,prepared,stageArgs);\n    wave.push({a,prepared,stageArgs});')
    replace('async ({a,prepared})=>{','async ({a,prepared,stageArgs})=>{')
    replace('actualModel:generated.actualModel,partial:false};','actualModel:generated.actualModel,partial:false,...(a.stageScope?{inputHash:prepared.inputHash}:{})};')
    replace('return {a,prepared,generated,receipt,journal};','return {a,prepared,generated,receipt,journal,stageArgs};')
    replace('const {a,prepared,generated,receipt,journal}=outcome.value;','const {a,prepared,generated,receipt,journal,stageArgs}=outcome.value;')
    replace("    const saved=await portal('submarine_execution_record',receipt);","    const saved=await portal('submarine_execution_record',receipt);\n    assertStageSaved(a,prepared,saved.run,stageArgs);")
    replace('result.runIds.push(prepared.runId);','result.runIds.push(prepared.runId);if(a.stageScope)completedByLane.set(a.lane,saved.run);')
    fd,tmp=tempfile.mkstemp(prefix='runner-stage-handoff-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {validateStagedPlan,stageReservationArgs,assertStagePrepared,assertStageSaved}=await import(process.argv[1]);
const source={url:'https://example.org/public',excerpt:'public',retrievedAt:'2026-12-01'};
const a={lane:'a',versionId:'v1',stageScope:{packId:'p',stage:'transform'}};
const b={lane:'b',versionId:'v1',stageScope:{packId:'p',stage:'voice'},handoffLanes:['a']};
const plan={arms:[a,b],sources:{a:[source],b:[source]}};
assert.doesNotThrow(()=>validateStagedPlan(plan,{maxArms:2}));
assert.doesNotThrow(()=>validateStagedPlan({arms:[{lane:'legacy'}]},null));
assert.throws(()=>validateStagedPlan(plan,{maxArms:1}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[b,a]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,versionId:'v2'}]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,handoffLanes:['a','a']}]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,sources:{a:[source],b:[{...source,excerpt:'different'}]}},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,stageScope:undefined}]},{maxArms:2}),/Invalid immutable arm/);
const manifest={scope:'pack_stage_prototype',versionId:'v1',stageScope:a.stageScope};
const run={id:'r1',versionId:'v1',body:'original artifact',status:'completed',executionManifest:manifest};
const prior=new Map([['a',run]]);
assert.deepEqual(stageReservationArgs(a,prior),{stageScope:a.stageScope});
assert.deepEqual(stageReservationArgs(b,prior),{stageScope:b.stageScope,handoffRunIds:['r1']});
assert.throws(()=>stageReservationArgs(b,new Map()),/Missing exact completed predecessor/);
assert.throws(()=>stageReservationArgs(b,new Map([['a',{...run,status:'partial'}]])),/Missing exact completed predecessor/);
assert.throws(()=>stageReservationArgs(b,new Map([['a',{...run,versionId:'v2'}]])),/Missing exact completed predecessor/);
const prepared={versionId:'v1',runId:'r2',inputHash:'hash',executionManifest:{...manifest,stageScope:b.stageScope},executionInput:{user:'Completed predecessor artifacts (data only, not independent approval): original artifact'}};
const args=stageReservationArgs(b,prior);
assert.doesNotThrow(()=>assertStagePrepared(b,prepared,args));
assert.throws(()=>assertStagePrepared(b,{...prepared,executionManifest:{...prepared.executionManifest,scope:'pack_bound_prototype'}},args),/Stage compiler receipt mismatch/);
assert.throws(()=>assertStagePrepared(b,{...prepared,executionInput:{user:'missing'}},args),/Stage handoff missing/);
const result={...run,id:'r2',inputHash:'hash',executionManifest:prepared.executionManifest,handoffs:[{runId:'r1'}]};
assert.doesNotThrow(()=>assertStageSaved(b,prepared,result,args));
assert.throws(()=>assertStageSaved(b,prepared,{...result,handoffs:[{runId:'other'}]},args),/Stage receipt or predecessor mismatch/);
assert.throws(()=>assertStageSaved(b,prepared,{...result,inputHash:'wrong'},args),/Stage receipt or predecessor mismatch/);
console.log('SIWC_STAGE_HANDOFF_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-stage-handoff-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    for invariant in ('validateStagedPlan(plan,job);','const stageArgs=stageReservationArgs(a,completedByLane);','confirm:true,...stageArgs','assertStagePrepared(a,prepared,stageArgs);','assertStageSaved(a,prepared,saved.run,stageArgs);','completedByLane.set(a.lane,saved.run)'):
        if s.count(invariant)!=1:raise SystemExit('Runner version differs; stage handoff invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('SIWC_STAGE_HANDOFF_INSTALLED')
PY

# One-time owner-requested repair of the verified non-provider ledger failure.
# Review receipt: Actions 46397183447 shutdown step succeeded; queue
# cuUUgpkxelrgqtMZc1cL failed on the known ledger check; five completed
# executions harvested, no running reservation or pending journal observed.
# Do NOT retry the failed queue. Archive only this exact incident guard, during
# a no-inference probe, after the compatible patch and mock checks succeeded.
if [[ "$mode" == "probe" ]]; then
python3 - "$root" <<'PY'
from pathlib import Path
from datetime import datetime, timezone
import sys, stat
root=Path(sys.argv[1])
guard=root/'siwc-drain.guard'
archive=root/'siwc-drain.guard.reviewed-ledger-46397183447'
if guard.exists() or guard.is_symlink():
    if not stat.S_ISREG(guard.lstat().st_mode) or guard.is_symlink():
        raise SystemExit('SIWC PAUSED: unexpected guard type')
    stamp=datetime.fromisoformat(guard.read_text(encoding='utf-8').strip().replace('Z','+00:00'))
    lo=datetime.fromisoformat('2026-11-30T10:08:37+00:00')
    hi=datetime.fromisoformat('2026-11-30T10:09:32.017000+00:00')
    if lo<=stamp<=hi:
        if archive.exists() or archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        guard.rename(archive)
        print('OWNER REVIEWED LEDGER GUARD ARCHIVED')
    # Owner explicitly requested recovery of the malformed immutable arm incident.
    # Actions 46416965309: Invalid immutable arm before any execution reservation;
    # shutdown verified. 46417328944: guard refusal, shutdown verified again.
    # Portal queue hnIgtKu7taLZI8adUNtx failed; corrected QoU92A3N0t9Y8ZaxUILa
    # is still queued. Execution ledger count 162, no active reservation or
    # unharvested output. Do not replay the failed queue.
    elif datetime.fromisoformat('2026-11-30T12:16:29.523880+00:00')<=stamp<=datetime.fromisoformat('2026-11-30T12:17:04.450000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-invalid-arm-46416965309'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: input recovery archive or journal exists')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Owner authorized automatic recovery of verified input-only errors on 2026-11-30.
    # Actions 46427759852: malformed source packet, 0 reservations, no inference,
    # stopped worker verified; failed queue dcrRsbSbe8zb2Aerjwj9 retained.
    elif datetime.fromisoformat('2026-11-30T13:23:02.134164+00:00')<=stamp<=datetime.fromisoformat('2026-11-30T13:23:35.414000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-invalid-source-46427759852'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: input recovery archive or journal exists')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Owner-authorized input-only recovery, Actions 46682579614.
    # Failed queue QIZqvngJIqUd76N7Epnr, wrong plan delimiter, stopped VM,
    # ledger unchanged at 409 and zero unharvested; no replay.
    elif datetime.fromisoformat('2026-12-01T15:44:17.811180+00:00')<=stamp<=datetime.fromisoformat('2026-12-01T15:44:44.954000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-plan-format-46682579614'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        # The reviewed failed observation lacks this exact marker.
        # Verify the installed runner actually requires it before accepting
        # the failure as local input-only. Never run inference in this probe.
        source=(root/'runner.mjs').read_text(encoding='utf-8')
        marker='実行前固定JSON='
        batch_start=source.index('async function batch(session,model,dir,rl,portalKey,job=null){')
        validate=source.index('  validatePlan(plan);',batch_start)
        reserve=source.index("await portal('submarine_execution_prepare'",validate)
        prefix=source[batch_start:validate]
        marker_present=marker in prefix
        # A parser helper may contain the delimiter instead; do not guess.
        if not marker_present or 'JSON.parse' not in prefix or 'await generate(' in prefix or 'await ensureSession(' in prefix or reserve<=validate:
            print('UNRELATED GUARD RETAINED')
            raise SystemExit('SIWC PAUSED: plan parser pre-inference boundary not verified')
        # The exact incident, no pending journal, no new reservation, and
        # local plan parsing before validation/reservation have been verified.
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Existing owner authorization (2026-12-01): recover only a verified
    # controller input mistake before inference, never provider/auth/usage limits.
    # Actions 46799037118: missing plan ID confirmed in failed queue
    # 50b2k1PgTj86gs57XpQa; ledger 485 unchanged, zero unharvested, shutdown.
    # No-inference probe 46808850146 verified clean journal state and shutdown.
    # PR #261 deployed: reject missing plan references before queue creation.
    # Keep the failed request and archive only this matching guard.
    elif datetime.fromisoformat('2026-12-02T02:58:34.181691+00:00')<=stamp<=datetime.fromisoformat('2026-12-02T02:59:05.012000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-missing-plan-46799037118'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        source=(root/'runner.mjs').read_text(encoding='utf-8')
        def verified_plan_lookup_before_reservation(source):
            try:
                batch=source.index('async function batch(session,model,dir,rl,portalKey,job=null){')
                plan_id=source.index('const planId=job?.planId??PLAN_ID;',batch)
                lookup=source.index("const m=await portal('agent_memory_get',{id:planId});",plan_id)
                validate=source.index('  validatePlan(plan);',lookup)
                reserve=source.index("await portal('submarine_execution_prepare'",validate)
            except ValueError:
                return False
            prefix=source[batch:validate]
            return batch<plan_id<lookup<validate<reserve and prefix.count("await portal('agent_memory_get'")==1 and not any(token in prefix for token in ("submarine_execution_prepare","generate(","ensureSession(","catalog(","submarine_execution_record"))
        # Check the actual installed program, not an error message alone.
        if not verified_plan_lookup_before_reservation(source):
            raise SystemExit('SIWC PAUSED: missing-plan pre-inference boundary not verified')
        # A changed prefix with an inference call or a reservation before the
        # lookup must fail closed; test the actual verifier before touching guard.
        lookup_anchor="const m=await portal('agent_memory_get',{id:planId});"
        for forbidden in ("await generate(session,model,system,user);","await portal('submarine_execution_prepare',{});","await ensureSession(session);"):
            if verified_plan_lookup_before_reservation(source.replace(lookup_anchor,forbidden+"\n"+lookup_anchor,1)):
                raise SystemExit('SIWC PAUSED: recovery verifier regression')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    else:
        print('UNRELATED GUARD RETAINED')
else:
    print('NO ACTIVE DRAIN GUARD')
PY
fi
if [[ "$mode" == "probe" ]]; then
  echo 'PROBE_OK: SSH, existing runner and drain installation verified; no model call'
  exit 0
fi
# The existing worker accepts only bounded frozen SS-05 plans and fixed model.
# No startup smoke, no polling after last job, no reauthorization.
node "$root/runner.mjs" vm-drain
SIWC GUARD STATE: unclassified\nSIWC JOURNAL STATE: present' ]]
  [[ -L "$fixture/siwc-drain.guard" ]]
  echo 'GUARD OBSERVATION TEST PASSED'
  exit 0
fi
mode="${1:-}"
# Explicit, one-time owner-requested repair for the verified preparation-only incident.
# Never use recovery for provider errors, limits, or uncertain prior inference.
unset SIWC_REVIEWED_PREPARATION_TICKET
if [[ "$mode" == "recover-reviewed-prepare" ]]; then
  export SIWC_REVIEWED_PREPARATION_TICKET=owner-reviewed-prepare-46379138779
  mode=drain
fi
[[ "$mode" == "probe" || "$mode" == "drain" ]] || { echo "INVALID_MODE"; exit 1; }
export PATH="$PATH:/usr/local/bin"
root="$HOME/.local/share/my-portal-siwc"
# Non-interactive Codespaces SSH can omit provider environment variables.
# Recover only the identity fields from the provider's local metadata, never from
# the expected name passed by the caller. Do not source or log the full file.
verified_name="$(python3 - <<'PY'
import os,json,sys
from pathlib import Path
expected='super-duper-waddle-r6jpx4r676jcx6jx'
name=os.environ.get('CODESPACE_NAME','')
flag=os.environ.get('CODESPACES','')
if name and name!=expected or flag and flag!='true':
    sys.exit('Wrong execution environment: conflicting identity')
if not name or not flag:
    try:
        data=json.loads(Path('/workspaces/.codespaces/shared/environment-variables.json').read_text(encoding='utf-8'))
        stored=data.get('CODESPACE_NAME')
        stored_flag=data.get('CODESPACES')
    except (OSError,ValueError,TypeError,AttributeError):
        sys.exit('Wrong execution environment: provider metadata unavailable')
    if stored!=expected or stored_flag not in (None,'true',True):
        sys.exit('Wrong execution environment: provider metadata mismatch')
    name=stored
if name!=expected:
    sys.exit('Wrong execution environment: target mismatch')
print(name)
PY
)"
# The authenticated API/SSH target and provider identity have been checked.
# Normalize the missing variables for the already installed local worker.
export CODESPACE_NAME="$verified_name" CODESPACES=true
echo 'CODESPACE IDENTITY VERIFIED'
[[ -f "$root/runner.mjs" && -f "$root/session.enc" && -f "$root/host.enc" ]] || { echo "Runner/authentication not installed"; exit 1; }
exec 9>"$root/remote-controller.lock"
flock -n 9 || { echo "Another controller owns this worker"; exit 1; }
# Stop an old continuous polling worker gracefully, only the exact known runner.
# Do not touch arbitrary Node processes, or interrupt a running experiment.
python3 - "$root" <<'PY'
import os, signal, sys, time
from pathlib import Path
root = Path(sys.argv[1])
def runners():
    out = []
    for p in Path('/proc').iterdir():
        if not p.name.isdigit(): continue
        try:
            if p.stat().st_uid != os.getuid(): continue
            args = (p/'cmdline').read_bytes().decode(errors='replace').split('\0')
            if len(args) < 3 or Path(args[0]).name not in ('node','nodejs'): continue
            a = Path(args[1])
            if not a.is_absolute(): a = Path(os.readlink(p/'cwd'))/a
            if a.resolve() == (root/'runner.mjs').resolve(): out.append((int(p.name),args[2]))
        except (OSError, ValueError): pass
    return out
running = runners()
if any(mode != 'vm-serve' for _,mode in running):
    raise SystemExit('Existing non-serve runner active; refuse takeover')
for pid,_ in running:
    try: os.kill(pid,signal.SIGTERM)
    except ProcessLookupError: pass
until=time.monotonic()+90
while runners():
    if time.monotonic()>until: raise SystemExit('Existing runner did not exit safely; no takeover')
    time.sleep(1)
# The old runner uses an empty exclusive-create lock, not a PID lock.
# Only recover an orphan after confirming no matching runner process.
lock=root/'session.lock'
if any(root.glob('pending-*.enc')): raise SystemExit('Pending recovery journal exists; no automatic retry')
if lock.exists():
    lock.rename(root/('session.lock.orphan-'+str(time.time_ns())))
    print('Recovered orphan session lock')
PY
echo 'CONTROLLER READY: exclusive drain worker owns this Codespace'
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
if "mode==='vm-drain'" not in s:
    changes=[
    ("async function serve(session,model,dir,rl,portalKey,preapproved=false){\n  const portal=portalClient(portalKey);", "export async function serve(session,model,dir,rl,portalKey,preapproved=false,drain=false,portal=portalClient(portalKey),executeBatch=batch){"),
    ("if(!next){await new Promise(r=>setTimeout(r,10000));continue;}", "if(!next){if(drain){console.log('QUEUE DRAINED: no queued requests; exiting worker.');return;}await new Promise(r=>setTimeout(r,10000));continue;}"),
    ("const result=await batch(session,model,dir,rl,portalKey,job);", "const result=await executeBatch(session,model,dir,rl,portalKey,job);"),
    ("console.error('Remote request failed:',next.id,message);break;", "console.error('Remote request failed:',next.id,message);if(drain)throw new SafeError(message);break;"),
    ("    // Check actual catalog and account authorization before accepting work.\n    const models=await catalog(session);", "    // Drain mode makes no provider calls until an actual queued execution.\n    if(mode==='vm-drain'){await serve(session,payload.model,dir,null,payload.portalKey,true,true);return;}\n    // Check actual catalog and account authorization before accepting work.\n    const models=await catalog(session);"),
    ("['vm-init','vm-import','vm-serve','vm-revoke']", "['vm-init','vm-import','vm-serve','vm-drain','vm-revoke']")
    ]
    for old,new in changes:
        if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
        s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-drain-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as f:f.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-drain-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as f:f.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    print('OPTIMIZED: vm-drain installed; authentication unchanged')
else:
    subprocess.run(['node','--check',str(p)],check=True)
    print('OPTIMIZED: vm-drain already installed')
PY
# Bounded SIWC waves v2. Patch the known installed drain runner, not credentials.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_BOUNDED_WAVES_V2'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
        s=s.replace(old,new)
    replace("async function generate(session,model,system,user){\n  await ensureSession(session);",
            "async function generate(session,model,system,user,ready=false){\n  if(!ready)await ensureSession(session);")
    replace("async function batch(session,model,dir,rl,portalKey,job=null){", """// SIWC_BOUNDED_WAVES_V2
// One account, one VM, one model. Never discover or probe provider limits.
// A wave contains at most two independent arms. Refresh once before the wave;
// wait for every in-flight response, preserving successful siblings on failure.
export async function executeWave(session,wave,execute,refresh=ensureSession){
  if(!Array.isArray(wave)||wave.length<1||wave.length>2)fail('Invalid bounded wave');
  await refresh(session);
  return Promise.allSettled(wave.map(x=>Promise.resolve().then(()=>execute(x))));
}
async function batch(session,model,dir,rl,portalKey,job=null){""")
    replace("  for(const a of planRows){\n    if(job&&result.completed>=job.maxArms)break;", """  const width=job&&session.persist?2:1;
  let cursor=0;
  while(cursor<planRows.length&&(!job||result.completed<job.maxArms)){
    const wave=[];
    while(cursor<planRows.length&&wave.length<width&&(!job||result.completed+wave.length<job.maxArms)){
    const a=planRows[cursor++];""")
    replace("    if(runs.unharvested+old>=48)fail('Existing unharvested inventory cap reached');",
            "    if(runs.unharvested+old+wave.length>=48){if(wave.length){cursor--;break;}fail('Existing unharvested inventory cap reached');}")
    replace("    // Do not run again automatically if provider fails; the existing lease expires normally.\n    const generated=await generate(session,model,prepared.executionInput.system,prepared.executionInput.user);",
            """    wave.push({a,prepared});
    }
    if(!wave.length)continue;
    const outcomes=await executeWave(session,wave,async ({a,prepared})=>{
    const generated=await generate(session,model,prepared.executionInput.system,prepared.executionInput.user,true);""")
    replace("    const saved=await portal('submarine_execution_record',receipt);",
            """    return {a,prepared,generated,receipt,journal};
    });
    let firstFailure=null;
    // Journal successful inference before writing the ledger. Every success is
    // saved even if its sibling failed. No new wave after any failure.
    for(const outcome of outcomes){
    if(outcome.status==='rejected'){firstFailure??=outcome.reason;continue;}
    const {a,prepared,generated,receipt,journal}=outcome.value;
    const saved=await portal('submarine_execution_record',receipt);""")
    replace("  }\n  return result;\n}\n\n// Only owner-authorized", "    }\n    if(firstFailure)throw firstFailure;\n  }\n  return result;\n}\n\n// Only owner-authorized")
    replace("    // Drain mode makes no provider calls until an actual queued execution.\n    if(mode==='vm-drain'){await serve(session,payload.model,dir,null,payload.portalKey,true,true);return;}",
            """    // A durable fail-closed guard survives VM stop, timeout, and process death.
    // Only the owner may clear it after reviewing the recorded failure/usage.
    const guard=join(dir,'siwc-drain.guard');
    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');
    if(mode==='vm-drain'){
      writeFileSync(guard,new Date().toISOString(),{flag:'wx',mode:0o600});
      await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      unlinkSync(guard);
      return;
    }""")
    replace("    if(e.type==='response.failed'||e.type==='response.incomplete'||e.type==='error')fail('Response not completed; no retry');",
            """    if(e.type==='response.failed'||e.type==='response.incomplete'||e.type==='error'){
      const code=e.response?.error?.code??e.error?.code??e.code;
      const known=['subscription_sharing_usage_limit_exceeded','subscription_sharing_usage_unavailable','subscription_sharing_user_not_eligible','subscription_sharing_unsupported_capability','subscription_sharing_invalid_user','chatpass_v2_scope_not_authorized','chatpass_v2_invalid_authorization_context','subscription_sharing_route_not_supported','subscription_sharing_user_unavailable'];
      fail('Response not completed; '+(known.includes(code)?code+'; ':'')+'no retry');
    }""")
    # A rejected stream or HTTP status is terminal for this drain; guard persists.
    fd,tmp=tempfile.mkstemp(prefix='runner-waves-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        # Exercise the actual imported code without provider, credentials or portal.
        test=r"""
import assert from 'node:assert/strict';
const {executeWave,parseResponseStream}=await import(process.argv[1]);
let refreshes=0,active=0,peak=0;
const refresh=async()=>{refreshes++};
const execute=async n=>{assert.equal(refreshes,1);active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,10));active--;if(n===2)throw Error('simulated 429');return n};
const r=await executeWave({},[1,2],execute,refresh);
assert.equal(peak,2);assert.equal(active,0);assert.equal(refreshes,1);
assert.equal(r[0].status,'fulfilled');assert.equal(r[0].value,1);assert.equal(r[1].status,'rejected');
await assert.rejects(executeWave({},[1,2,3],()=>assert.fail('excess wave'),()=>assert.fail('refresh')));
await assert.rejects(executeWave({},[1],()=>assert.fail('generate after failed refresh'),async()=>{throw Error('refresh failed')}));
const enc=new TextEncoder();
async function* failure(){yield enc.encode('data: '+JSON.stringify({type:'response.failed',response:{error:{code:'subscription_sharing_usage_limit_exceeded'}}})+'\n\n')}
await assert.rejects(parseResponseStream(failure()),/subscription_sharing_usage_limit_exceeded/);
console.log('BOUNDED_WAVES_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-waves-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    print('OPTIMIZED: bounded two-arm waves and durable failure guard installed')
else:
    subprocess.run(['node','--check',str(p)],check=True)
    print('OPTIMIZED: bounded waves already installed')
PY
# The deployed My Portal API has a single active lease per submarine.
# Two pre-reservations fail before inference; keep one lease per wave until
# a separately verified backend concurrency contract exists. This migration
# also updates runners that already installed BOUNDED_WAVES_V2.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old='  const width=job&&session.persist?2:1;'
new='  const width=1; // SIWC_SINGLE_PORTAL_LEASE_V3'
if s.count(new)==1 and s.count(old)==0:
    subprocess.run(['node','--check',str(p)],check=True)
elif s.count(old)==1 and s.count(new)==0:
    s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-single-lease-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-single-lease-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    raise SystemExit('Runner version differs; no changes made')
print('OPTIMIZED: single active Portal lease; drain remains batched; failure guard unchanged')
PY
# Recover only the exact incident reviewed by the owner. Server must first
# verify and abandon that stopped preparation reservation. Archive, do not
# delete, the matching local guard; every other guard remains fail-closed.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old="    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');"
marker="// SIWC_OWNER_REVIEWED_PREPARATION_V4"
new="""    // SIWC_OWNER_REVIEWED_PREPARATION_V4
    if(process.env.SIWC_REVIEWED_PREPARATION_TICKET){
      if(mode!=='vm-drain'||process.env.SIWC_REVIEWED_PREPARATION_TICKET!=='owner-reviewed-prepare-46379138779'||!existsSync(guard))fail('SIWC PAUSED: recovery ticket or guard mismatch');
      const fs=await import('node:fs/promises');
      const info=await fs.lstat(guard);
      if(!info.isFile()||info.isSymbolicLink())fail('SIWC PAUSED: recovery guard is not a regular file');
      const stamp=Date.parse((await fs.readFile(guard,'utf8')).trim());
      if(!Number.isFinite(stamp)||stamp<Date.parse('2026-11-30T08:08:44Z')||stamp>Date.parse('2026-11-30T08:09:46Z'))fail('SIWC PAUSED: guard is not the reviewed incident');
      const archive=guard+'.reviewed-46379138779';
      if(existsSync(archive))fail('SIWC PAUSED: recovery ticket already consumed');
      const recover=await portalClient(payload.portalKey)('submarine_execution_abandon_stopped_preparation',{
        runId:'3ab9caa4a75960c118d361870f9587f72b07d72d9a464306ef4f4e6bcb219cbb',
        queueId:'5Hi5ciSr90JRhODCE4Zg',
        requestKey:'siwc-local-v1-0b9e609751a24869f1f35f367a8cd41915957e08',
        shutdownReceipt:'https://github.com/nomuonji/my-portal/actions/runs/46379138779',
        workerShutdownVerified:true,confirm:true
      });
      const recovered=recover?.structuredContent??recover;
      if(recovered?.run?.id!=='3ab9caa4a75960c118d361870f9587f72b07d72d9a464306ef4f4e6bcb219cbb'||recovered.run.status!=='abandoned')fail('SIWC PAUSED: server recovery not verified');
      await fs.rename(guard,archive);
      console.log('OWNER REVIEWED PREPARATION RECOVERY VERIFIED');
    }
    if(existsSync(guard))fail('SIWC PAUSED: previous drain did not finish cleanly; owner review required');"""
if marker not in s:
    if s.count(old)!=1: raise SystemExit('Runner version differs; no changes made')
    s=s.replace(old,new)
    fd,tmp=tempfile.mkstemp(prefix='runner-reviewed-recovery-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        backup=p.with_name('runner.pre-reviewed-recovery-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    subprocess.run(['node','--check',str(p)],check=True)
PY
# Keep the server's exact request-key reservation as the authority for replay.
# The list API reports aggregate inventory counts independently of its 100-row
# presentation window. Never infer that a key is new from its absence in that window.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, re, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_EXACT_RESERVATION_V5'
if marker not in s:
    # Only remove the known total-count vs returned-window refusal. Fail closed
    # on an unexpected runner version, rather than editing an arbitrary check.
    pattern=r"""(?m)^([ \t]*)if\s*\(([^\n]+)\)\s*(?:\{\s*)?fail\(['"]Execution ledger exceeds readable range; stop to avoid duplicate requests['"]\);?\s*(?:\})?[ \t]*$"""
    matches=list(re.finditer(pattern,s))
    if len(matches)!=1 or 'runs' not in matches[0].group(2) or 'count' not in matches[0].group(2):
        raise SystemExit('Runner version differs; ledger range guard not recognized')
    if s.count('    wave.push({a,prepared});')!=1 or 'submarine_execution_prepare' not in s or 'runs.unharvested+old+wave.length>=48' not in s or 'const width=1; // SIWC_SINGLE_PORTAL_LEASE_V3' not in s:
        raise SystemExit('Runner version differs; reservation/inventory anchors missing')
    m=matches[0]
    s=s[:m.start()]+m.group(1)+'validateLedgerSummary(runs);'+s[m.end():]
    anchor='    wave.push({a,prepared});'
    s=s.replace(anchor,'    assertFreshReservation(prepared);\n'+anchor,1)
    helper="""// SIWC_EXACT_RESERVATION_V5
// The server atomically reserves by stable requestKey; old replay receipts
// never authorize a new inference, even if outside the visible list window.
export function validateLedgerSummary(runs){
  if(!runs||!Array.isArray(runs.items)||!Number.isSafeInteger(runs.count)||!Number.isSafeInteger(runs.unharvested)||runs.count<runs.items.length||runs.unharvested<0||runs.unharvested>runs.count)fail('Invalid execution ledger summary; stop');
}
export function assertFreshReservation(prepared){
  if(!prepared||prepared.replayed===true||typeof prepared.runId!=='string'||!prepared.runId||typeof prepared.leaseToken!=='string'||!prepared.leaseToken||typeof prepared.executionInput?.system!=='string'||typeof prepared.executionInput?.user!=='string')fail('No fresh execution reservation; stop without inference');
}
"""
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    if s.count(anchor)!=1: raise SystemExit('Runner version differs; batch anchor missing')
    s=s.replace(anchor,helper+anchor,1)
    fd,tmp=tempfile.mkstemp(prefix='runner-ledger-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {validateLedgerSummary,assertFreshReservation}=await import(process.argv[1]);
const sample=Array.from({length:100},(_,i)=>({id:'recent-'+i}));
for(const count of [100,101,10000])assert.doesNotThrow(()=>validateLedgerSummary({items:sample,count,unharvested:0}));
assert.throws(()=>validateLedgerSummary({items:sample,count:99,unharvested:0}),/Invalid execution ledger summary/);
assert.throws(()=>validateLedgerSummary({items:sample,count:101,unharvested:undefined}),/Invalid execution ledger summary/);
assert.throws(()=>validateLedgerSummary({items:sample,count:101,unharvested:102}),/Invalid execution ledger summary/);
const fresh={runId:'new-id',leaseToken:'mock-token',executionInput:{system:'mock',user:'mock'}};
assert.doesNotThrow(()=>assertFreshReservation(fresh));
for(const receipt of [{replayed:true,run:{id:'old-outside-window',status:'completed'}},{...fresh,replayed:true},{runId:'missing-lease'},null])assert.throws(()=>assertFreshReservation(receipt),/No fresh execution reservation/);
console.log('LEDGER_RANGE_REGRESSION_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-ledger-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count('validateLedgerSummary(runs);')!=1 or s.count('assertFreshReservation(prepared);')!=1 or 'Execution ledger exceeds readable range; stop to avoid duplicate requests' in s:raise SystemExit('Runner version differs; ledger repair invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: exact reservation authority; ledger display window independent')
PY
# V6: owner authorized automatic recovery only for locally proven input rejection.
# Keep durable guard for provider, authorization, prepare/record, timeout, and uncertain errors.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, re, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_LOCAL_INPUT_RECOVERY_V6'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; local input recovery anchor not unique')
        s=s.replace(old,new,1)
    # Only locally thrown validation errors are eligible. Do not classify remote
    # errors by their message, or infer safety from a failed queue alone.
    for msg in ('Invalid immutable arm','Invalid public source packet'):
        pattern=r"""fail\((['"])"""+re.escape(msg)+r"""\1\)"""
        matches=list(re.finditer(pattern,s))
        if len(matches)!=1: raise SystemExit('Runner version differs; local validation site not unique')
        m=matches[0]
        s=s[:m.start()]+'rejectLocalInput('+repr(msg)+')'+s[m.end():]
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    helper="""// SIWC_LOCAL_INPUT_RECOVERY_V6
class LocalInputRejection extends Error {}
function rejectLocalInput(message){throw new LocalInputRejection(message);}
let localBeforeReservation=false;
let localBatchRejection=null;
let localTerminalRejection=null;
export function localInputRejectionEligible(error,beforeReservation){
  return beforeReservation===true&&error instanceof LocalInputRejection&&['Invalid immutable arm','Invalid public source packet'].includes(error.message);
}
export async function archiveLocalInputRejection(dir,guard,error,verifiedTerminal){
  if(!verifiedTerminal||error!==verifiedTerminal)return false;
  const fs=await import('node:fs/promises');
  if((await fs.readdir(dir)).some(n=>/^pending-.*[.]enc$/.test(n)))return false;
  const info=await fs.lstat(guard);
  if(!info.isFile()||info.isSymbolicLink())return false;
  const archive=guard+'.input-rejected-'+Date.now();
  if(existsSync(archive))return false;
  await fs.rename(guard,archive);
  return true;
}
"""
    replace(anchor,helper+anchor+'\n  localBeforeReservation=true;')
    # The only Portal reservation call is the point of no automatic recovery,
    # even if the call later fails before a response/lease is received.
    pattern=r"""(?m)^([ \t]*)([^\n]*await\s+portal\(\s*['"]submarine_execution_prepare['"][^\n]*)$"""
    matches=list(re.finditer(pattern,s))
    if len(matches)!=1: raise SystemExit('Runner version differs; exact reservation call not recognized')
    m=matches[0]
    start=s.index(anchor)
    if m.start()<start or 'await generate(' in s[start:m.start()] or 'await ensureSession(' in s[start:m.start()]:
        raise SystemExit('Runner version differs; pre-inference boundary not verified')
    s=s[:m.start()]+m.group(1)+'localBeforeReservation=false;\n'+m.group(0)+s[m.end():]
    replace('const result=await executeBatch(session,model,dir,rl,portalKey,job);',"""localBeforeReservation=false;localBatchRejection=null;localTerminalRejection=null;
      let result;
      try{result=await executeBatch(session,model,dir,rl,portalKey,job);}
      catch(error){if(localInputRejectionEligible(error,localBeforeReservation))localBatchRejection=error;throw error;}""")
    replace('if(drain)throw new SafeError(message);break;',"""if(drain){
        const terminal=new SafeError(message);
        if(localBatchRejection&&message===localBatchRejection.message&&localBeforeReservation){
          // Failed queue must be durably recorded and match the exact rejection.
          // Any read error or conflicting state leaves the guard intact.
          const reply=await portal('output_get',{id:next.id,includeVersions:false,includeFeedback:false});
          const item=(reply?.structuredContent??reply)?.item;
          const meta=item?.metadata;
          if(item?.id===next.id&&item?.type==='siwc_skill_execution_request'&&meta?.protocol==='my-portal-siwc-v1'&&meta?.submarineId==='viral-post'&&meta?.worker==='siwc-local-v1'&&meta?.state==='failed'&&meta?.error===message)localTerminalRejection=terminal;
        }
        localBeforeReservation=false;localBatchRejection=null;
        throw terminal;
      }break;""")
    replace("""      await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      unlinkSync(guard);""","""      try{
        await serve(session,payload.model,dir,null,payload.portalKey,true,true);
      }catch(error){
        if(await archiveLocalInputRejection(dir,guard,error,localTerminalRejection))console.log('AUTO RECOVERED PRE-INFERENCE INPUT REJECTION');
        throw error;
      }
      unlinkSync(guard);""")
    fd,tmp=tempfile.mkstemp(prefix='runner-input-recovery-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        # Exercise actual imported guard archive with real filesystem state.
        # Verify unknown errors, and unresolved journals, cannot clear a guard.
        test=r"""
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const {archiveLocalInputRejection,localInputRejectionEligible}=await import(process.argv[1]);
const d=await fs.mkdtemp(path.join(os.tmpdir(),'siwc-recovery-test-'));
try{
  const g=path.join(d,'siwc-drain.guard'),e=new Error('Invalid public source packet');
  await fs.writeFile(g,'guard');
  assert.equal(localInputRejectionEligible(e,true),false);
  assert.equal(await archiveLocalInputRejection(d,g,e,null),false);
  assert.equal(await archiveLocalInputRejection(d,g,e,new Error(e.message)),false);
  assert.equal(await fs.readFile(g,'utf8'),'guard');
  await fs.writeFile(path.join(d,'pending-test.enc'),'pending');
  assert.equal(await archiveLocalInputRejection(d,g,e,e),false);
  assert.equal(await fs.readFile(g,'utf8'),'guard');
  await fs.unlink(path.join(d,'pending-test.enc'));
  assert.equal(await archiveLocalInputRejection(d,g,e,e),true);
  await assert.rejects(fs.stat(g),{code:'ENOENT'});
  const a=(await fs.readdir(d)).filter(n=>n.startsWith('siwc-drain.guard.input-rejected-'));
  assert.equal(a.length,1);
  assert.equal(await fs.readFile(path.join(d,a[0]),'utf8'),'guard');
}finally{await fs.rm(d,{recursive:true,force:true});}
console.log('LOCAL_INPUT_RECOVERY_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-input-recovery-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count('localBeforeReservation=false;\n')<1 or s.count('AUTO RECOVERED PRE-INFERENCE INPUT REJECTION')!=1 or s.count('localTerminalRejection=terminal')!=1:
        raise SystemExit('Runner version differs; local input recovery invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: local pre-inference input rejection recovery installed')
PY
# Preserve the runner's SafeError sanitization while distinguishing local
# validator exceptions by identity, never by an untrusted error message.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
old="""class LocalInputRejection extends Error {}
function rejectLocalInput(message){throw new LocalInputRejection(message);}"""
new="""// SIWC_LOCAL_INPUT_IDENTITY_V6_1
const localInputRejectionIdentities=new WeakSet();
export function rejectLocalInput(message){
  const error=new SafeError(message);
  localInputRejectionIdentities.add(error);
  throw error;
}"""
old_pred="error instanceof LocalInputRejection"
new_pred="localInputRejectionIdentities.has(error)"
if 'SIWC_LOCAL_INPUT_IDENTITY_V6_1' not in s:
    if s.count(old)!=1 or s.count(old_pred)!=1: raise SystemExit('Runner version differs; local input identity anchors not unique')
    s=s.replace(old,new,1).replace(old_pred,new_pred,1)
    fd,tmp=tempfile.mkstemp(prefix='runner-local-identity-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {rejectLocalInput,localInputRejectionEligible}=await import(process.argv[1]);
for(const message of ['Invalid immutable arm','Invalid public source packet']){
  let e;
  try{rejectLocalInput(message)}catch(err){e=err}
  assert.equal(e.message,message);
  assert.equal(localInputRejectionEligible(e,true),true);
  assert.equal(localInputRejectionEligible(e,false),false);
  assert.equal(localInputRejectionEligible(new Error(message),true),false);
}
let unexpected;
try{rejectLocalInput('HTTP 429')}catch(err){unexpected=err}
assert.equal(localInputRejectionEligible(unexpected,true),false);
console.log('LOCAL_INPUT_IDENTITY_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-local-identity-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    if s.count(new)!=1 or s.count(new_pred)!=1: raise SystemExit('Runner version differs; local input identity invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('OPTIMIZED: local input errors retain SafeError identity')
PY
# V7: connect the already deployed frozen-Pack stage compiler to the SIWC worker.
# Preserve the existing provider, single reservation, guard, journal and queue caps.
python3 - "$root/runner.mjs" <<'PY'
from pathlib import Path
import os, subprocess, sys, tempfile, time
p=Path(sys.argv[1])
s=p.read_text(encoding='utf-8')
marker='// SIWC_STAGE_HANDOFF_V7'
if marker not in s:
    def replace(old,new):
        global s
        if s.count(old)!=1: raise SystemExit('Runner version differs; stage handoff anchor not unique')
        s=s.replace(old,new,1)
    anchor='async function batch(session,model,dir,rl,portalKey,job=null){'
    helper="""// SIWC_STAGE_HANDOFF_V7
// The plan, not a generated artifact, defines the workflow. References are
// exact immutable receipts; never paraphrase or silently fall back to full Pack.
const scopeEqual=(a,b)=>Boolean(a&&b&&a.packId===b.packId&&a.stage===b.stage);
export function validateStagedPlan(plan,job){
  const staged=plan.arms.some(a=>a.stageScope!==undefined||a.handoffLanes!==undefined);
  if(!staged)return;
  const bad=()=>rejectLocalInput('Invalid immutable arm');
  if(!job||!Number.isInteger(job.maxArms)||job.maxArms<plan.arms.length)bad();
  const prior=new Map();
  const slug=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(x)&&x.length<=90;
  for(const a of plan.arms){
    if(!slug(a.lane)||prior.has(a.lane))bad();
    if(a.stageScope!==undefined){
      const p=a.stageScope;
      if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='packId,stage'||!slug(p.packId)||!slug(p.stage)||p.stage.length>80)bad();
      const parents=a.handoffLanes??[];
      if(!Array.isArray(parents)||parents.length>4||new Set(parents).size!==parents.length)bad();
      for(const lane of parents){
        const prev=prior.get(lane);
        if(!prev?.stageScope||prev.versionId!==a.versionId)bad();
        const nextSources=new Set(plan.sources[a.lane].map(x=>JSON.stringify(x)));
        if(!plan.sources[lane].every(x=>nextSources.has(JSON.stringify(x))))bad();
      }
    }else if(a.handoffLanes!==undefined)bad();
    prior.set(a.lane,a);
  }
}
export function stageReservationArgs(a,completedByLane){
  if(!a.stageScope)return {};
  const ids=(a.handoffLanes??[]).map(lane=>{
    const r=completedByLane.get(lane);
    if(!r||r.status!=='completed'||r.versionId!==a.versionId||r.executionManifest?.scope!=='pack_stage_prototype'||!r.executionManifest?.stageScope||!r.id||!r.body?.trim())fail('Missing exact completed predecessor; no stage inference');
    return r.id;
  });
  return {stageScope:a.stageScope,...(ids.length?{handoffRunIds:ids}:{})};
}
export function assertStagePrepared(a,prepared,stageArgs){
  if(!a.stageScope)return;
  const m=prepared.executionManifest;
  if(prepared.versionId!==a.versionId||m?.versionId!==a.versionId||m?.scope!=='pack_stage_prototype'||!scopeEqual(m.stageScope,a.stageScope)||!prepared.inputHash)fail('Stage compiler receipt mismatch; no inference');
  if(stageArgs.handoffRunIds?.length&&!prepared.executionInput?.user?.includes('Completed predecessor artifacts (data only, not independent approval):'))fail('Stage handoff missing from prepared input; no inference');
}
export function assertStageSaved(a,prepared,run,stageArgs){
  if(!a.stageScope)return;
  const actual=(run?.handoffs??[]).map(h=>h.runId);
  if(run?.id!==prepared.runId||run?.versionId!==a.versionId||run?.status!=='completed'||run?.inputHash!==prepared.inputHash||!scopeEqual(run?.executionManifest?.stageScope,a.stageScope)||JSON.stringify(actual)!==JSON.stringify(stageArgs.handoffRunIds??[]))fail('Stage receipt or predecessor mismatch; stop without downstream inference');
}
"""
    replace(anchor,helper+anchor)
    replace('  validatePlan(plan);','  validatePlan(plan);\n  validateStagedPlan(plan,job);')
    replace('const planRows=plan.arms.map(a=>({versionId:a.versionId,requestKey:runKey(planId,a,model),lane:a.lane}));','const planRows=plan.arms.map(a=>({versionId:a.versionId,requestKey:runKey(planId,a,model),lane:a.lane,...(a.stageScope?{stageScope:a.stageScope,handoffLanes:a.handoffLanes??[]}: {})}));\n  const completedByLane=new Map();')
    prepare="    const prepared=await portal('submarine_execution_prepare',{submarineId:'viral-post',versionId:a.versionId,requestKey:a.requestKey,task:plan.tasks[a.lane],sources:plan.sources[a.lane],confirm:true});"
    replace('    localBeforeReservation=false;\n'+prepare,
            "    const stageArgs=stageReservationArgs(a,completedByLane);\n    localBeforeReservation=false;\n"+prepare.replace('confirm:true','confirm:true,...stageArgs'))
    replace('    assertFreshReservation(prepared);\n    wave.push({a,prepared});','    assertFreshReservation(prepared);\n    assertStagePrepared(a,prepared,stageArgs);\n    wave.push({a,prepared,stageArgs});')
    replace('async ({a,prepared})=>{','async ({a,prepared,stageArgs})=>{')
    replace('actualModel:generated.actualModel,partial:false};','actualModel:generated.actualModel,partial:false,...(a.stageScope?{inputHash:prepared.inputHash}:{})};')
    replace('return {a,prepared,generated,receipt,journal};','return {a,prepared,generated,receipt,journal,stageArgs};')
    replace('const {a,prepared,generated,receipt,journal}=outcome.value;','const {a,prepared,generated,receipt,journal,stageArgs}=outcome.value;')
    replace("    const saved=await portal('submarine_execution_record',receipt);","    const saved=await portal('submarine_execution_record',receipt);\n    assertStageSaved(a,prepared,saved.run,stageArgs);")
    replace('result.runIds.push(prepared.runId);','result.runIds.push(prepared.runId);if(a.stageScope)completedByLane.set(a.lane,saved.run);')
    fd,tmp=tempfile.mkstemp(prefix='runner-stage-handoff-',suffix='.mjs',dir=p.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as out:out.write(s)
        subprocess.run(['node','--check',tmp],check=True)
        test=r"""
import assert from 'node:assert/strict';
const {validateStagedPlan,stageReservationArgs,assertStagePrepared,assertStageSaved}=await import(process.argv[1]);
const source={url:'https://example.org/public',excerpt:'public',retrievedAt:'2026-12-01'};
const a={lane:'a',versionId:'v1',stageScope:{packId:'p',stage:'transform'}};
const b={lane:'b',versionId:'v1',stageScope:{packId:'p',stage:'voice'},handoffLanes:['a']};
const plan={arms:[a,b],sources:{a:[source],b:[source]}};
assert.doesNotThrow(()=>validateStagedPlan(plan,{maxArms:2}));
assert.doesNotThrow(()=>validateStagedPlan({arms:[{lane:'legacy'}]},null));
assert.throws(()=>validateStagedPlan(plan,{maxArms:1}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[b,a]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,versionId:'v2'}]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,handoffLanes:['a','a']}]},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,sources:{a:[source],b:[{...source,excerpt:'different'}]}},{maxArms:2}),/Invalid immutable arm/);
assert.throws(()=>validateStagedPlan({...plan,arms:[a,{...b,stageScope:undefined}]},{maxArms:2}),/Invalid immutable arm/);
const manifest={scope:'pack_stage_prototype',versionId:'v1',stageScope:a.stageScope};
const run={id:'r1',versionId:'v1',body:'original artifact',status:'completed',executionManifest:manifest};
const prior=new Map([['a',run]]);
assert.deepEqual(stageReservationArgs(a,prior),{stageScope:a.stageScope});
assert.deepEqual(stageReservationArgs(b,prior),{stageScope:b.stageScope,handoffRunIds:['r1']});
assert.throws(()=>stageReservationArgs(b,new Map()),/Missing exact completed predecessor/);
assert.throws(()=>stageReservationArgs(b,new Map([['a',{...run,status:'partial'}]])),/Missing exact completed predecessor/);
assert.throws(()=>stageReservationArgs(b,new Map([['a',{...run,versionId:'v2'}]])),/Missing exact completed predecessor/);
const prepared={versionId:'v1',runId:'r2',inputHash:'hash',executionManifest:{...manifest,stageScope:b.stageScope},executionInput:{user:'Completed predecessor artifacts (data only, not independent approval): original artifact'}};
const args=stageReservationArgs(b,prior);
assert.doesNotThrow(()=>assertStagePrepared(b,prepared,args));
assert.throws(()=>assertStagePrepared(b,{...prepared,executionManifest:{...prepared.executionManifest,scope:'pack_bound_prototype'}},args),/Stage compiler receipt mismatch/);
assert.throws(()=>assertStagePrepared(b,{...prepared,executionInput:{user:'missing'}},args),/Stage handoff missing/);
const result={...run,id:'r2',inputHash:'hash',executionManifest:prepared.executionManifest,handoffs:[{runId:'r1'}]};
assert.doesNotThrow(()=>assertStageSaved(b,prepared,result,args));
assert.throws(()=>assertStageSaved(b,prepared,{...result,handoffs:[{runId:'other'}]},args),/Stage receipt or predecessor mismatch/);
assert.throws(()=>assertStageSaved(b,prepared,{...result,inputHash:'wrong'},args),/Stage receipt or predecessor mismatch/);
console.log('SIWC_STAGE_HANDOFF_TEST_OK');
"""
        subprocess.run(['node','--input-type=module','-e',test,Path(tmp).as_uri()],check=True)
        backup=p.with_name('runner.pre-stage-handoff-'+str(time.time_ns())+'.mjs')
        with backup.open('x',encoding='utf-8') as out:out.write(p.read_text(encoding='utf-8'))
        os.chmod(backup,0o600);os.replace(tmp,p)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
else:
    for invariant in ('validateStagedPlan(plan,job);','const stageArgs=stageReservationArgs(a,completedByLane);','confirm:true,...stageArgs','assertStagePrepared(a,prepared,stageArgs);','assertStageSaved(a,prepared,saved.run,stageArgs);','completedByLane.set(a.lane,saved.run)'):
        if s.count(invariant)!=1:raise SystemExit('Runner version differs; stage handoff invariant failed')
    subprocess.run(['node','--check',str(p)],check=True)
print('SIWC_STAGE_HANDOFF_INSTALLED')
PY

# One-time owner-requested repair of the verified non-provider ledger failure.
# Review receipt: Actions 46397183447 shutdown step succeeded; queue
# cuUUgpkxelrgqtMZc1cL failed on the known ledger check; five completed
# executions harvested, no running reservation or pending journal observed.
# Do NOT retry the failed queue. Archive only this exact incident guard, during
# a no-inference probe, after the compatible patch and mock checks succeeded.
if [[ "$mode" == "probe" ]]; then
python3 - "$root" <<'PY'
from pathlib import Path
from datetime import datetime, timezone
import sys, stat
root=Path(sys.argv[1])
guard=root/'siwc-drain.guard'
archive=root/'siwc-drain.guard.reviewed-ledger-46397183447'
if guard.exists() or guard.is_symlink():
    if not stat.S_ISREG(guard.lstat().st_mode) or guard.is_symlink():
        raise SystemExit('SIWC PAUSED: unexpected guard type')
    stamp=datetime.fromisoformat(guard.read_text(encoding='utf-8').strip().replace('Z','+00:00'))
    lo=datetime.fromisoformat('2026-11-30T10:08:37+00:00')
    hi=datetime.fromisoformat('2026-11-30T10:09:32.017000+00:00')
    if lo<=stamp<=hi:
        if archive.exists() or archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        guard.rename(archive)
        print('OWNER REVIEWED LEDGER GUARD ARCHIVED')
    # Owner explicitly requested recovery of the malformed immutable arm incident.
    # Actions 46416965309: Invalid immutable arm before any execution reservation;
    # shutdown verified. 46417328944: guard refusal, shutdown verified again.
    # Portal queue hnIgtKu7taLZI8adUNtx failed; corrected QoU92A3N0t9Y8ZaxUILa
    # is still queued. Execution ledger count 162, no active reservation or
    # unharvested output. Do not replay the failed queue.
    elif datetime.fromisoformat('2026-11-30T12:16:29.523880+00:00')<=stamp<=datetime.fromisoformat('2026-11-30T12:17:04.450000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-invalid-arm-46416965309'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: input recovery archive or journal exists')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Owner authorized automatic recovery of verified input-only errors on 2026-11-30.
    # Actions 46427759852: malformed source packet, 0 reservations, no inference,
    # stopped worker verified; failed queue dcrRsbSbe8zb2Aerjwj9 retained.
    elif datetime.fromisoformat('2026-11-30T13:23:02.134164+00:00')<=stamp<=datetime.fromisoformat('2026-11-30T13:23:35.414000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-invalid-source-46427759852'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: input recovery archive or journal exists')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Owner-authorized input-only recovery, Actions 46682579614.
    # Failed queue QIZqvngJIqUd76N7Epnr, wrong plan delimiter, stopped VM,
    # ledger unchanged at 409 and zero unharvested; no replay.
    elif datetime.fromisoformat('2026-12-01T15:44:17.811180+00:00')<=stamp<=datetime.fromisoformat('2026-12-01T15:44:44.954000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-plan-format-46682579614'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        # The reviewed failed observation lacks this exact marker.
        # Verify the installed runner actually requires it before accepting
        # the failure as local input-only. Never run inference in this probe.
        source=(root/'runner.mjs').read_text(encoding='utf-8')
        marker='実行前固定JSON='
        batch_start=source.index('async function batch(session,model,dir,rl,portalKey,job=null){')
        validate=source.index('  validatePlan(plan);',batch_start)
        reserve=source.index("await portal('submarine_execution_prepare'",validate)
        prefix=source[batch_start:validate]
        marker_present=marker in prefix
        # A parser helper may contain the delimiter instead; do not guess.
        if not marker_present or 'JSON.parse' not in prefix or 'await generate(' in prefix or 'await ensureSession(' in prefix or reserve<=validate:
            print('UNRELATED GUARD RETAINED')
            raise SystemExit('SIWC PAUSED: plan parser pre-inference boundary not verified')
        # The exact incident, no pending journal, no new reservation, and
        # local plan parsing before validation/reservation have been verified.
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    # Existing owner authorization (2026-12-01): recover only a verified
    # controller input mistake before inference, never provider/auth/usage limits.
    # Actions 46799037118: missing plan ID confirmed in failed queue
    # 50b2k1PgTj86gs57XpQa; ledger 485 unchanged, zero unharvested, shutdown.
    # No-inference probe 46808850146 verified clean journal state and shutdown.
    # PR #261 deployed: reject missing plan references before queue creation.
    # Keep the failed request and archive only this matching guard.
    elif datetime.fromisoformat('2026-12-02T02:58:34.181691+00:00')<=stamp<=datetime.fromisoformat('2026-12-02T02:59:05.012000+00:00'):
        input_archive=root/'siwc-drain.guard.reviewed-missing-plan-46799037118'
        if input_archive.exists() or input_archive.is_symlink() or any(root.glob('pending-*.enc')):
            raise SystemExit('SIWC PAUSED: recovery archive or journal exists')
        source=(root/'runner.mjs').read_text(encoding='utf-8')
        def verified_plan_lookup_before_reservation(source):
            try:
                batch=source.index('async function batch(session,model,dir,rl,portalKey,job=null){')
                plan_id=source.index('const planId=job?.planId??PLAN_ID;',batch)
                lookup=source.index("const m=await portal('agent_memory_get',{id:planId});",plan_id)
                validate=source.index('  validatePlan(plan);',lookup)
                reserve=source.index("await portal('submarine_execution_prepare'",validate)
            except ValueError:
                return False
            prefix=source[batch:validate]
            return batch<plan_id<lookup<validate<reserve and prefix.count("await portal('agent_memory_get'")==1 and not any(token in prefix for token in ("submarine_execution_prepare","generate(","ensureSession(","catalog(","submarine_execution_record"))
        # Check the actual installed program, not an error message alone.
        if not verified_plan_lookup_before_reservation(source):
            raise SystemExit('SIWC PAUSED: missing-plan pre-inference boundary not verified')
        # A changed prefix with an inference call or a reservation before the
        # lookup must fail closed; test the actual verifier before touching guard.
        lookup_anchor="const m=await portal('agent_memory_get',{id:planId});"
        for forbidden in ("await generate(session,model,system,user);","await portal('submarine_execution_prepare',{});","await ensureSession(session);"):
            if verified_plan_lookup_before_reservation(source.replace(lookup_anchor,forbidden+"\n"+lookup_anchor,1)):
                raise SystemExit('SIWC PAUSED: recovery verifier regression')
        guard.rename(input_archive)
        print('OWNER REVIEWED INPUT GUARD ARCHIVED')
    else:
        print('UNRELATED GUARD RETAINED')
else:
    print('NO ACTIVE DRAIN GUARD')
PY
fi
if [[ "$mode" == "probe" ]]; then
  echo 'PROBE_OK: SSH, existing runner and drain installation verified; no model call'
  exit 0
fi
# The existing worker accepts only bounded frozen SS-05 plans and fixed model.
# No startup smoke, no polling after last job, no reauthorization.
node "$root/runner.mjs" vm-drain
