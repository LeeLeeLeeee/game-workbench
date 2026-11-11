import json, subprocess, time
from pathlib import Path
root=Path(__file__).resolve().parent
cmd=["/Users/iyeonghyeon/.nvm/versions/node/v22.12.0/bin/claude","-p","--resume","bda8399c-4d6e-4feb-87ea-8c264c42972e","--model","claude-sonnet-5-5","--effort","max","--output-format","stream-json","--verbose","--permission-mode","acceptEdits","--tools","Bash,Edit,Glob,Grep,Read,Write","--allowedTools","Bash,Edit,Glob,Grep,Read,Write","--disable-slash-commands","--strict-mcp-config","--mcp-config",'{"mcpServers":{}}',"--no-chrome"]
started=time.time()
(root/"transition-invocation.json").write_text(json.dumps({"model":"claude-sonnet-5-5","effort":"max","startedEpoch":started,"workflowStartedEpoch":1794125818},indent=2))
with (root/"transition-claude.jsonl").open("w") as log, (root/"transition-stderr.log").open("w") as err:
 result=subprocess.run(cmd,input=(root/"transition-task.txt").read_text(),text=True,stdout=log,stderr=err,cwd="/Users/iyeonghyeon/agent-lab/game-workbench")
(root/"transition-result.json").write_text(json.dumps({"exitCode":result.returncode,"seconds":round(time.time()-started,2)},indent=2))
print("Sonnet completed",result.returncode,flush=True)
