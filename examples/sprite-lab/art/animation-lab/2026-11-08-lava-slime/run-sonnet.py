import subprocess
from pathlib import Path
import time
import json
import sys
D=Path(__file__).resolve().parent
prefix=sys.argv[1] if len(sys.argv)>1 else 'sonnet'
start=time.time()
cmd=['/Users/iyeonghyeon/.nvm/versions/node/v22.12.0/bin/claude','-p','--model','claude-sonnet-5-5','--effort','max','--output-format','stream-json','--verbose','--permission-mode','acceptEdits','--tools','Bash,Edit,Glob,Grep,Read,Write','--allowedTools','Bash,Edit,Glob,Grep,Read,Write','--disable-slash-commands','--strict-mcp-config','--mcp-config','{"mcpServers":{}}','--no-chrome']
if len(sys.argv)>2:
    cmd.extend(['--resume',sys.argv[2]])
with (D/f'{prefix}.jsonl').open('w') as out, (D/f'{prefix}.stderr').open('w') as err:
    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=out,stderr=err,cwd=D.parents[4],text=True)
    (D/f'{prefix}-process.json').write_text(json.dumps({'pid':proc.pid,'startedEpoch':start,'model':'claude-sonnet-5-5','effort':'max'}))
    try:
        proc.communicate((D/f'{prefix}-request.txt').read_text(),timeout=1200)
    except subprocess.TimeoutExpired:
        proc.terminate()
        proc.wait(timeout=10)
    result={'exit':proc.returncode,'seconds':round(time.time()-start,1)}
    (D/f'{prefix}-exit.json').write_text(json.dumps(result))
    print(json.dumps(result))
