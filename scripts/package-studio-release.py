"""Package only source files; never nest earlier ZIPs, reports, or real env files."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import subprocess, os, json, hashlib

root = Path.cwd()
base = os.environ['NICO_STUDIO_BASE']
version = json.loads((root/'package.json').read_text())['version']
paths = [p for p in subprocess.check_output(['git','ls-files','-z']).decode().split('\0') if p]
paths = [p for p in paths if not p.startswith(('nico-shelf-v0.27.1-ui-review/','browser-report/','_release/')) and not p.endswith('.zip') and (not p.startswith('.env') or p=='.env.example')]
files = {p:(root/p).read_bytes() for p in paths if (root/p).is_file()}
changed = set(subprocess.check_output(['git','diff','--name-only','-z',base,'HEAD']).decode().split('\0'))
protected = ['public/privacy.html','public/terms.html','public/googled889d693a27cca76.html','wrangler.jsonc']
for p in protected:
    assert files[p] == subprocess.check_output(['git','show',base+':'+p]),p
out = root/'_release'
out.mkdir(exist_ok=True)
report = {'source_commit':subprocess.check_output(['git','rev-parse','HEAD']).decode().strip(), 'base_commit':base, 'policy':'Existing legal-text assertion remains enabled and unresolved', 'files':[]}
update = {p:b for p,b in files.items() if p in changed or p.startswith('.')}
for p in protected: assert p not in update
for kind,data in [('full',files),('update',update)]:
    target=out/('nico_shelf_v'+version+'_'+kind+'.zip')
    with ZipFile(target,'w',ZIP_DEFLATED,compresslevel=9) as z:
        for p,b in sorted(data.items()):z.writestr(p,b)
    with ZipFile(target) as z:assert z.testzip() is None
    report['files'].append({'filename':target.name,'bytes':target.stat().st_size,'sha256':hashlib.sha256(target.read_bytes()).hexdigest()})
baseline = {p:subprocess.check_output(['git','show',base+':'+p]) for p in files if p not in update}
assert {**baseline,**update} == files
(out/'validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print('NICO_PACKAGE='+json.dumps(report))
