"""Create review material only. No submission or package side effects."""
import json
from pathlib import Path
import re
import sys

base = Path(__file__).resolve().parent
manifest = json.loads((base.parents[1]/'src/statemotion/panel/manifest.json').read_text())
if len(sys.argv) != 2 or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{1,127}',sys.argv[1]):
    sys.exit('Pass a separate ID issued by the Adobe distribution portal.')
if sys.argv[1] in (manifest['id'],'io.github.anmol2k5.statemotion.internalqa2602'):
    sys.exit('Direct and QA IDs cannot be used here.')
manifest['id']=sys.argv[1]
def icon(name, size):
    return dict(width=size,height=size,path=f'icons/{name}.svg',scale=[1,2],
                theme=['darkest','dark','medium','light','lightest'])
manifest['icons']=[dict(icon('plugin',48),species=['pluginList'])]
manifest['entrypoints'][0]['icons']=[icon('panel',23)]
print(json.dumps(manifest,indent=2))
