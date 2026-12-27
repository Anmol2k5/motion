from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import sys,json,re
from xml.etree import ElementTree
src=Path('src/statemotion')
win=Path('windows')
paths=set(Path('shared/generated').glob('*.hpp'))
for folder in ['adobe','renderer','progress']:
 for f in (src/folder).iterdir():
  if f.suffix in ['.h','.hpp','.r','.cpp','.vcxproj'] and 'test' not in f.stem:paths.add(f)
for node in ElementTree.parse(src/'adobe/statemotion_effect.vcxproj').findall('.//{*}ClCompile[@Include]'):
 assert node.attrib['Include'].split(chr(92))[-1] in {p.name for p in paths}
names={p.name for p in paths}
for p in paths:
 for inc in re.findall(r'#include "([^"]+)"',p.read_text()):
  if inc.startswith(('../progress/','../renderer/','statemotion_','parameter_')):assert Path(inc).name in names,inc
with ZipFile(sys.argv[1]) as panel,ZipFile(win/'StateMotion-Windows-x64.zip','w',ZIP_DEFLATED) as out:
 assert json.loads(panel.read('manifest.json'))['host']['minVersion']=='26.3.0'
 for name in ['Build-StateMotion.exe','README.txt','build.cmd','build.cpp']:out.write(win/name,name)
 out.write(sys.argv[1],'StateMotion.ccx')
 for name in panel.namelist():out.writestr('panel/'+name,panel.read(name))
 for p in sorted(paths):out.write(p)
