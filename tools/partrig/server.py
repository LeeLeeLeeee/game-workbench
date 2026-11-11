"""MCP stdio server entry for .mcp.json: python3 tools/partrig/server.py (same as python3 -m partrig.mcp)."""
import sys

sys.dont_write_bytecode = True

from partrig.mcp import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
