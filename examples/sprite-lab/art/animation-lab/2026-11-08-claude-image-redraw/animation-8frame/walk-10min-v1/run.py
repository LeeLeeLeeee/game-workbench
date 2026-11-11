import json, subprocess, time
from pathlib import Path
root=Path(__file__).resolve().parent
cmd=["/Users/iyeonghyeon/.nvm/versions/node/v22.12.0/bin/claude","-p","--model","claude-sonnet-5-5","--effort","max","--output-format","stream-json","--verbose","--permission-mode","acceptEdits","--tools","Bash,Edit,Glob,Grep,Read,Write","--allowedTools","Bash,Edit,Glob,Grep,Read,Write","--disable-slash-commands","--strict-mcp-config","--mcp-config",'{"mcpServers":{}}',"--no-chrome"]
started=time.time()
(root/"invocation.json").write_text(json.dumps({"model":"claude-sonnet-5-5","effort":"max","startedEpoch":started,"workflowStartedEpoch":1794125818},indent=2))
with (root/"claude.jsonl").open("w") as log, (root/"stderr.log").open("w") as err:
 result=subprocess.run(cmd,input=(root/"task.txt").read_text(),text=True,stdout=log,stderr=err,cwd="/Users/iyeonghyeon/agent-lab/game-workbench")
(root/"result.json").write_text(json.dumps({"exitCode":result.returncode,"seconds":round(time.time()-started,2)},indent=2))
print("Sonnet completed",result.returncode,flush=True)
