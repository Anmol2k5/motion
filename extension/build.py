import json, pathlib, subprocess,zipfile
P=pathlib.Path
data=[]
for f in sorted(P('../src/statemotion/panel/presets/bundled').glob('*.stmpreset')):
 p=json.loads(f.read_text())
 q=p['parameters']
 if all(k.startswith(('transition.','transform.')) for k in q):
  if not all(q.get('transform.scaleX.'+side,1)==q.get('transform.scaleY.'+side,1) for side in 'ab'):continue
  data.append({k:p[k] for k in ['name','category','description','parameters']})
print(len(data))
P('catalog.json').write_text(json.dumps(data))
subprocess.run(['esbuild','app.js','--bundle','--platform=browser','--external:premierepro','--target=es2019','--outfile=main.js'],check=True)
with zipfile.ZipFile('StateMotion-Keys.ccx','w',zipfile.ZIP_DEFLATED) as z:
 for f in ['manifest.json','index.html','main.js','mark.png','board.png']:z.write(f)

P('StateMotion-Keys.zip').write_bytes(P('StateMotion-Keys.ccx').read_bytes())
