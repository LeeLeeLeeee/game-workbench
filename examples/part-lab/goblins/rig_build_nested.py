#!/usr/bin/env python3
"""Run rig_build for the nested squad folders with the normal path validator."""
import json
import sys

from partrig import schema, tools


# rig_build currently declares NAME where preview_data correctly declares DIR.
# Keep the correction in this process; the repository's tool is unchanged.
schema.TOOLS['rig_build'][1]['properties']['dir'] = schema.DIR
name = sys.argv[1]
result, _ = tools.call('rig_build', {'dir': f'goblins/{name}', 'char': name, 'export': True})
print(json.dumps(result, ensure_ascii=False, indent=2))
if not result['ok']:
    sys.exit(1)
