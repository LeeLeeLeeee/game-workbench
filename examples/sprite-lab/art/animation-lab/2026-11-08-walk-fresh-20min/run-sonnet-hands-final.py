import subprocess
from pathlib import Path
import time
import json
D=Path(__file__).resolve().parent
start=time.time()
cmd=['/Users/iyeonghyeon/.nvm/versions/node/v22.12.0/bin/claude','-p','--resume','0f3e6bc9-6c86-41a9-9191-d196dedee20c','--model','claude-sonnet-5-5','--effort','max','--output-format','stream-json','--verbose','--permission-mode','acceptEdits','--tools','Bash,Edit,Glob,Grep,Read,Write','--allowedTools','Bash,Edit,Glob,Grep,Read,Write','--disable-slash-commands','--strict-mcp-config','--mcp-config','{"mcpServers":{}}','--no-chrome']
with (D/'sonnet-hands-final.jsonl').open('w') as out, (D/'sonnet-hands-final.stderr').open('w') as err:
    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=out,stderr=err,cwd=D.parents[4],text=True)
    (D/'sonnet-hands-final-process.json').write_text(json.dumps({'pid':proc.pid,'startedEpoch':start,'model':'claude-sonnet-5-5','effort':'max'}))
    try:
        proc.communicate((D/'sonnet-hands-final.txt').read_text(),timeout=180)
    except subprocess.TimeoutExpired:
        proc.terminate()
        proc.wait(timeout=10)
    result={'exit':proc.returncode,'seconds':round(time.time()-start,1)}
    (D/'sonnet-hands-final-exit.json').write_text(json.dumps(result))
    print(json.dumps(result))
