#!/usr/bin/env bash
set -euo pipefail
umask 077
mode="${1:-}"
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
if [[ "$mode" == "probe" ]]; then
  echo 'PROBE_OK: SSH, existing runner and drain installation verified; no model call'
  exit 0
fi
# The existing worker accepts only bounded frozen SS-05 plans and fixed model.
# No startup smoke, no polling after last job, no reauthorization.
node "$root/runner.mjs" vm-drain
