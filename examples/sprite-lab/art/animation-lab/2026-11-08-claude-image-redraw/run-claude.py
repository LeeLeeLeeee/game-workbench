import subprocess,sys,time,json,os
from pathlib import Path
root=Path(__file__).resolve().parent
name=sys.argv[1]
model={'sonnet':'claude-sonnet-5-5','opus':'claude-opus-5-5'}[name]
out=root/name
cmd=['claude','-p','--model',model,'--effort','max','--output-format','stream-json','--verbose','--permission-mode','acceptEdits','--tools','Bash,Edit,Glob,Grep,Read,Write','--allowedTools','Bash,Edit,Glob,Grep,Read,Write','--disable-slash-commands','--strict-mcp-config','--mcp-config','{"mcpServers":{}}','--no-chrome']
started=time.time()
(out/'invocation.json').write_text(json.dumps({'modelRequested':model,'effort':'max','command':cmd,'startedEpoch':started},indent=2))
with (out/'claude-run.jsonl').open('w') as log,(out/'stderr.log').open('w') as err:
 p=subprocess.run(cmd,input=(out/'task.txt').read_text(),text=True,stdout=log,stderr=err,cwd=Path('/Users/iyeonghyeon/agent-lab/game-workbench'))
(out/'runner-result.json').write_text(json.dumps({'exitCode':p.returncode,'seconds':round(time.time()-started,2)},indent=2))
print(name,'finished',p.returncode,flush=True)
