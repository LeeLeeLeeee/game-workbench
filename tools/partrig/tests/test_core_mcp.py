"""MCP stdio server and CLI as separate processes (spec 5-2, 10 step 1)."""
import sys

sys.dont_write_bytecode = True

import base64  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
import subprocess  # noqa: E402
import unittest  # noqa: E402

from test_core_kit import PKG, CoreCase, sha  # noqa: E402


def env_for(root, no_bytecode_env: bool = False) -> dict:
    """The .mcp.json environment. no_bytecode_env drops PYTHONDONTWRITEBYTECODE to show that
    server.py alone keeps __pycache__ out."""
    env = dict(os.environ)
    env.update(PARTRIG_ROOT=str(root), PARTRIG_CHECKS="off", PYTHONPATH=str(PKG), PYTHONDONTWRITEBYTECODE="1")
    if no_bytecode_env:
        env.pop("PYTHONDONTWRITEBYTECODE")
    return env


class Mcp:
    def __init__(self, root, entry=("-m", "partrig.mcp"), no_bytecode_env=False):
        self.p = subprocess.Popen([sys.executable, *entry], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE, text=True, env=env_for(root, no_bytecode_env), cwd=str(root))
        self.raw: list[str] = []
        self.n = 0

    def send(self, obj) -> None:
        line = obj if isinstance(obj, str) else json.dumps(obj)
        self.p.stdin.write(line + "\n")
        self.p.stdin.flush()

    def recv(self) -> dict:
        line = self.p.stdout.readline()
        self.raw.append(line)
        return json.loads(line)

    def request(self, method, params=None) -> dict:
        self.n += 1
        msg = {"jsonrpc": "2.0", "id": self.n, "method": method}
        if params is not None:
            msg["params"] = params
        self.send(msg)
        res = self.recv()
        assert res["id"] == self.n, res
        return res

    def close(self) -> str:
        self.p.stdin.close()
        rest = self.p.stdout.read()
        self.p.wait(timeout=10)
        self.p.stdout.close()
        err = self.p.stderr.read()
        self.p.stderr.close()
        self.raw.append(rest)
        return err


class Server(CoreCase):
    def test_protocol(self):
        m = Mcp(self.root)
        try:
            r = m.request("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                         "clientInfo": {"name": "test", "version": "0"}})["result"]
            self.assertEqual(r["protocolVersion"], "2025-06-18")
            self.assertEqual(r["serverInfo"], {"name": "partrig", "version": "0.1.0"})
            self.assertEqual(r["capabilities"], {"tools": {"listChanged": False}})
            self.assertIn("rig_read", r["instructions"])
            m.send({"jsonrpc": "2.0", "method": "notifications/initialized"})
            self.assertEqual(m.request("ping")["result"], {})
            tools = m.request("tools/list")["result"]["tools"]
            self.assertEqual(len(tools), 37)  # 29 rig tools and 8 anim_* (2026-11-18)
            for t in tools:
                self.assertEqual(set(t), {"name", "description", "inputSchema"})
                self.assertIs(t["inputSchema"]["additionalProperties"], False)
                self.assertNotIn("\n", t["description"])
            r = m.request("tools/call", {"name": "rig_read", "arguments": {"char": "tiny"}})["result"]
            self.assertFalse(r["isError"])
            body = json.loads(r["content"][0]["text"])
            self.assertEqual((body["ok"], body["tool"], body["summary"]["parts"]), (True, "rig_read", 3))
            self.assertEqual(r["structuredContent"], body)
            r = m.request("tools/call", {"name": "part_move", "arguments": {
                "char": "tiny", "base_sha256": sha(self.r.file), "part": "head", "frames": ["walk:1"], "dx": 0, "dy": 1}})["result"]
            self.assertFalse(r["isError"], r["content"][0]["text"][:400])
            self.assertEqual(r["content"][1]["type"], "image")
            self.assertEqual(base64.b64decode(r["content"][1]["data"])[:8], b"\x89PNG\r\n\x1a\n")
            r = m.request("tools/call", {"name": "part_move", "arguments": {
                "char": "tiny", "base_sha256": "0" * 64, "part": "head", "frames": ["walk:1"], "dx": 0, "dy": 1.5}})["result"]
            self.assertTrue(r["isError"])
            self.assertEqual(json.loads(r["content"][0]["text"])["error"]["code"], "E_ARGS")
            self.assertEqual(m.request("tools/call", {"name": "run_lua", "arguments": {}})["error"]["code"], -32602)
            self.assertEqual(m.request("resources/list")["error"]["code"], -32601)
            m.send("{not json")
            self.assertEqual(m.recv()["error"]["code"], -32700)
            m.send([{"jsonrpc": "2.0", "id": 99, "method": "ping"}])
            self.assertEqual(m.recv()["error"]["code"], -32600)
            self.assertEqual(m.request("ping")["result"], {})   # still serving
        finally:
            err = m.close()
        for line in m.raw:
            for part in line.splitlines():
                msg = json.loads(part)
                self.assertEqual(msg["jsonrpc"], "2.0")
        self.assertNotIn("Traceback", err)

    def test_old_protocol_and_spec_entry(self):
        m = Mcp(self.root, entry=(str(PKG / "server.py"),), no_bytecode_env=True)
        try:
            r = m.request("initialize", {"protocolVersion": "2024-11-05"})["result"]
            self.assertEqual(r["protocolVersion"], "2024-11-05")
            r = m.request("tools/call", {"name": "cand_status", "arguments": {"char": "tiny"}})["result"]
            self.assertNotIn("structuredContent", r)
            m2 = Mcp(self.root)
            try:
                self.assertEqual(m2.request("initialize", {"protocolVersion": "1999-01-01"})["result"]["protocolVersion"],
                                 "2025-11-25")
            finally:
                m2.close()
        finally:
            m.close()
        self.assertFalse((PKG / "partrig" / "__pycache__").exists())

    def test_refuses_to_start_without_root(self):
        env = env_for(self.root)
        env["PARTRIG_ROOT"] = str(self.tmp / "missing")
        p = subprocess.run([sys.executable, "-m", "partrig.mcp"], input="", capture_output=True, text=True, env=env,
                           timeout=30)
        self.assertEqual(p.returncode, 1)
        self.assertEqual(p.stdout, "")


class Cli(CoreCase):
    def run_cli(self, *argv):
        return subprocess.run([sys.executable, "-m", "partrig", *argv], capture_output=True, text=True,
                              env=env_for(self.root), timeout=60)

    def test_exit_codes(self):
        p = self.run_cli("rig_read", '{"char": "tiny"}')
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertTrue(json.loads(p.stdout)["ok"])
        p = self.run_cli("variant_rows", "--json", '{"char": "tiny", "part": "eye", "variant": "open"}')
        self.assertEqual((p.returncode, json.loads(p.stdout)["rows"]), (0, ["1", "1"]))
        p = self.run_cli("rig_read", '{"char": "nope"}')
        self.assertEqual(p.returncode, 1)
        self.assertEqual(json.loads(p.stdout)["error"]["code"], "E_NOT_FOUND")
        self.assertEqual(self.run_cli("rig_read", "{bad").returncode, 2)
        self.assertEqual(self.run_cli("no_such_tool", "{}").returncode, 2)
        self.assertEqual(self.run_cli().returncode, 2)
        p = self.run_cli("list")
        self.assertEqual(len(json.loads(p.stdout)), 37)  # 29 rig tools and 8 anim_*


if __name__ == "__main__":
    unittest.main()
