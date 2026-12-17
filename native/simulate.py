# Offline launcher test with temporary mock tools and a fake client.
from pathlib import Path
import subprocess,os,tempfile,sys,shutil,json
if sys.platform != "linux":
    raise SystemExit("Run this simulation on Linux only.")

node=shutil.which('node')
for client,arch in [('Vencord','arm64'),('Equicord','x86_64')]:
 with tempfile.TemporaryDirectory(prefix="Desktop Setup & Tests ") as root:
  d=Path(root)
  repo=d/'Library/Application Support/StreamWindows/clients'/client
  app=d/'Library/Application Support/discord/app-0.0.427/Discord.app'
  res=app/'Contents/Resources'
  for folder in (res,repo/'src/plugins',repo/'scripts/build',d/'bin'):
   folder.mkdir(parents=True)
  (res/'app.asar').write_text('original')
  mod='Vendicated' if client=='Vencord' else 'Equicord'
  subprocess.run(['git','init','-q'],cwd=repo,check=True)
  subprocess.run(['git','remote','add','origin','https://github.com/'+mod+'/'+client+'.git'],cwd=repo,check=True)
  (repo/'package.json').write_text(json.dumps(dict(name=client.lower(),packageManager='pnpm@12.15.0')))
  (repo/'pnpm-lock.yaml').touch()
  (repo/'scripts/build/build.mjs').touch()
  (repo/'scripts/runInstaller.mjs').write_text('''
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir=path.join(process.argv.at(-1),"Contents/Resources");
assert.deepEqual(process.argv.slice(2,-1),["--","--install","--location"]);
fs.appendFileSync("attempts","*");
if (!process.env.BLOCK) {
 const base=path.resolve('dist',process.env.SW_CLIENT==='Vencord'?'patcher.js':'desktop');
 fs.renameSync(dir+"/app.asar", dir+"/_app.asar");
 fs.writeFileSync(dir+"/app.asar",'require('+JSON.stringify(base)+')');
} else console.error("Operation not permitted");
''')
  def exe(name,body):
   f=d/'bin'/name
   f.write_text('#!/bin/bash\nset -e\n'+body+'\n');f.chmod(0o755)
  exe("uname",'if [ "$1" = -s ]; then echo Darwin; else echo '+arch+'; fi')
  exe("sysctl","echo 0")
  exe('npm','echo 11')
  exe('pnpm','''case "$1" in
 --version) echo 12.15.0 ;;
 install) test "$2" = --frozen-lockfile ;;
 build)
    echo x >> builds
    out=dist; if [ "$SW_CLIENT" = Equicord ]; then out=dist/desktop; fi
    mkdir -p "$out"; echo patch > "$out/patcher.js"
    if [ -d src/userplugins/streamWindows ]; then cat src/userplugins/streamWindows/native.ts > "$out/patcher.js"; cat src/userplugins/streamWindows/{index.ts,ui.tsx,windowState.ts,diagnostics.ts} > "$out/renderer.js"; else echo absent > "$out/renderer.js"; fi ;;
 *) exit 55 ;;
 esac''')
  (d/'fake-mac.cjs').write_text('Object.defineProperty(process,"platform",{value:"darwin"});')
  exe("node",f'''if [ "$1" = -e ]; then exit 0; fi
exec "{node}" --require "$HOME/fake-mac.cjs" "$@"''')
  cache=d/"Library/Application Support/StreamWindows/tools"/("node-v24.24.0-darwin-"+("arm64" if arch=="arm64" else "x64"))
  cache.mkdir(parents=True);(cache/"bin").symlink_to(d/'bin')
  def invoke(action,block=False,plan='',fails=False):
   env=dict(os.environ,PATH=str(d/'bin')+':'+os.environ['PATH'],HOME=root,SW_SOURCE=str(repo),SW_PLAN=plan,SW_DETECT="1",SW_DISCORD=str(app),SW_CLIENT=client,SW_ACTION=action)
   if block:env['BLOCK']='yes'
   result=subprocess.run(['bash','Setup.command','--desktop'],env=env,stdin=subprocess.DEVNULL,capture_output=True,timeout=12,text=True)
   assert result.returncode==int(block or fails),result.stdout+result.stderr
   if block:assert "Connection failed." in result.stderr, result.stdout+result.stderr
   return result.stdout+result.stderr
  assert "SWPLAN|install|" in invoke('probe')
  assert not (repo/'builds').exists()
  assert "installation changed" in invoke('auto',plan='link',fails=True)
  assert not (repo/'builds').exists()
  invoke('auto',True,'install')
  assert "SWPLAN|link|" in invoke('probe')
  invoke('auto',plan='link')
  assert "SWPLAN|ready|" in invoke('probe')
  invoke('auto',plan='ready')
  assert (repo/'builds').read_text().count('x')==1
  invoke('install')
  assert (repo/'attempts').read_text()=='**'
  invoke('remove')
  assert not (repo/'src/userplugins/streamWindows').exists()
  invoke('build')
  assert (repo/'attempts').read_text()=='**'
  print('PASS',client,arch,'simulated macOS launcher + worker: permission failure, no-rebuild repair, no-repatch update, removal and build only')
