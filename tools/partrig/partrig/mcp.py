"""MCP stdio server: python3 -m partrig.mcp   (spec 5-2)

Newline-delimited JSON-RPC 2.0 on stdin/stdout, standard library only. stdout carries
messages and nothing else; logs go to stderr. No raw Lua or shell tool is exposed, and
every path stays under PARTRIG_ROOT.
"""
import sys

sys.dont_write_bytecode = True

import base64  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
import traceback  # noqa: E402
from pathlib import Path  # noqa: E402

from . import __version__, schema, tools  # noqa: E402

VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]
INSTRUCTIONS = ("Call rig_read first. One edit per request. Check the result's checks and compare.png, "
                "then accept. Ask the user before any edit that changes check criteria (criteria_change). "
                "For an animation draft (a plain frame-by-frame .aseprite, not a part rig) use the anim_* tools: "
                "anim_read first, pass the sha256 it returns as base_sha256, and look at each edit's before/after image.")


class Server:
    def __init__(self, out):
        self.out = out
        self.version = VERSIONS[0]

    def send(self, msg: dict) -> None:
        self.out.write(json.dumps(msg, ensure_ascii=False, separators=(",", ":")) + "\n")
        self.out.flush()

    def error(self, id_, code: int, message: str) -> None:
        self.send({"jsonrpc": "2.0", "id": id_, "error": {"code": code, "message": message}})

    def handle_line(self, line: str) -> None:
        line = line.strip()
        if not line:
            return
        try:
            msg = json.loads(line)
        except json.JSONDecodeError as e:
            self.error(None, -32700, f"parse error: {e}")
            return
        if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0" or not isinstance(msg.get("method"), str):
            if isinstance(msg, dict) and "method" not in msg and ("result" in msg or "error" in msg):
                return  # a response to nothing we sent; ignore
            self.error(msg.get("id") if isinstance(msg, dict) else None, -32600, "invalid request")
            return
        is_note = "id" not in msg
        params = msg.get("params") or {}
        if not isinstance(params, dict):
            if not is_note:
                self.error(msg["id"], -32602, "params must be an object")
            return
        try:
            result = self.dispatch(msg["method"], params, is_note)
        except RpcError as e:
            if not is_note:
                self.error(msg["id"], e.code, e.message)
            return
        except Exception as e:  # noqa: BLE001 - report, keep serving
            traceback.print_exc(file=sys.stderr)
            if not is_note:  # paths in results stay relative to PARTRIG_ROOT (spec 5-1)
                text = str(e).replace(os.environ.get("PARTRIG_ROOT", "\0") + os.sep, "")
                self.error(msg["id"], -32603, f"internal error: {text}")
            return
        if not is_note and result is not None:
            self.send({"jsonrpc": "2.0", "id": msg["id"], "result": result})

    def dispatch(self, method: str, params: dict, is_note: bool):
        if is_note:
            return None  # notifications/initialized and any other notification: no reply
        if method == "initialize":
            want = params.get("protocolVersion")
            self.version = want if want in VERSIONS else VERSIONS[0]
            return {"protocolVersion": self.version, "capabilities": {"tools": {"listChanged": False}},
                    "serverInfo": {"name": "partrig", "version": __version__}, "instructions": INSTRUCTIONS}
        if method == "ping":
            return {}
        if method == "tools/list":
            return {"tools": schema.tool_list()}
        if method == "tools/call":
            name = params.get("name")
            if name not in schema.TOOLS:
                raise RpcError(-32602, f"unknown tool: {name}")
            args = params.get("arguments")
            env, images = tools.call(name, {} if args is None else args)
            content = [{"type": "text", "text": json.dumps(env, ensure_ascii=False)}]
            for p in images:
                if Path(p).is_file():
                    content.append({"type": "image", "mimeType": "image/png",
                                    "data": base64.b64encode(Path(p).read_bytes()).decode("ascii")})
            res = {"content": content, "isError": not env["ok"]}
            if self.version >= "2025-06-18":
                res["structuredContent"] = env
            return res
        raise RpcError(-32601, f"method not found: {method}")


class RpcError(Exception):
    def __init__(self, code: int, message: str):
        super().__init__(message)
        self.code, self.message = code, message


def main() -> int:
    raw = os.environ.get("PARTRIG_ROOT")
    if not raw or not Path(raw).resolve().is_dir():
        print(f"partrig: PARTRIG_ROOT is not a directory: {raw!r}", file=sys.stderr)
        return 1
    os.environ["PARTRIG_ROOT"] = str(Path(raw).resolve())
    out = sys.stdout
    sys.stdout = sys.stderr  # stray prints must never corrupt the protocol stream
    server = Server(out)
    for line in sys.stdin:
        server.handle_line(line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
