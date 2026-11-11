"""CLI: python3 -m partrig <tool> '<json args>'   (also: <tool> --json '<json args>', list)

Prints the result envelope as JSON. Exit 0 = ok, 1 = tool error, 2 = usage error.
"""
import sys

sys.dont_write_bytecode = True

import json  # noqa: E402

from . import schema, tools  # noqa: E402


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__.strip(), file=sys.stderr)
        print("tools: " + ", ".join(schema.TOOLS), file=sys.stderr)
        return 2
    if argv[0] == "list":
        print(json.dumps(schema.tool_list(), ensure_ascii=False, indent=1))
        return 0
    tool, rest = argv[0], argv[1:]
    if rest and rest[0] == "--json":
        rest = rest[1:]
    if len(rest) != 1:
        print(f"usage: python3 -m partrig {tool} '<json args>'", file=sys.stderr)
        return 2
    try:
        args = json.loads(rest[0])
    except json.JSONDecodeError as e:
        print(f"bad JSON: {e}", file=sys.stderr)
        return 2
    if tool not in schema.TOOLS:
        print(f"unknown tool {tool}; tools: {', '.join(schema.TOOLS)}", file=sys.stderr)
        return 2
    env, _ = tools.call(tool, args)
    print(json.dumps(env, ensure_ascii=False, indent=1))
    return 0 if env["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
