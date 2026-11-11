import json
import subprocess
import time
from pathlib import Path

root = Path(__file__).resolve().parent
out = root / "sonnet"
session = "e6b3e462-9a28-4608-8896-00a266db6af6"
cmd = ["claude", "-p", "--resume", session, "--model", "claude-sonnet-5-5",
       "--effort", "max", "--output-format", "stream-json", "--verbose",
       "--permission-mode", "acceptEdits", "--tools", "Bash,Edit,Glob,Grep,Read,Write",
       "--allowedTools", "Bash,Edit,Glob,Grep,Read,Write", "--disable-slash-commands",
       "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--no-chrome"]
started = time.time()
(out / "revision-invocation.json").write_text(json.dumps({
    "modelRequested": "claude-sonnet-5-5", "effort": "max", "resumedSession": session,
    "command": cmd, "startedEpoch": started, "reason": "Representative-pose manager review"
}, indent=2))
with (out / "claude-revision.jsonl").open("w") as log, (out / "revision-stderr.log").open("w") as err:
    result = subprocess.run(cmd, input=(out / "manager-feedback.txt").read_text(), text=True,
                            stdout=log, stderr=err,
                            cwd="/Users/iyeonghyeon/agent-lab/game-workbench")
(out / "revision-result.json").write_text(json.dumps({
    "exitCode": result.returncode, "seconds": round(time.time() - started, 2)
}, indent=2))
print("Sonnet revision finished", result.returncode, flush=True)
