#!/usr/bin/env python3
"""Write status.json at a boundary.  usage: status.py <state> "<message>" [key=value ...]"""
import json, sys, datetime
from pathlib import Path
OUT = Path(__file__).resolve().parent.parent
state, msg = sys.argv[1], sys.argv[2]
extra = dict(a.split("=", 1) for a in sys.argv[3:])
p = OUT / "status.json"
cur = json.loads(p.read_text()) if p.exists() else {}
cur.update({"version": 1, "state": state, "message": msg, "model": "claude-sonnet-5-5",
            "registration": "none", "userApproval": "pending",
            "updatedAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds")})
cur.update(extra)
p.write_text(json.dumps(cur, indent=2, ensure_ascii=False) + "\n")
print(p.read_text())
