"""Create source download ZIPs in CI; production configuration is never included."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import os
import subprocess
root=Path.cwd()
paths=subprocess.check_output(['git','ls-files','-z']).decode().split('\0')
paths=[p for p in paths if p]
fixture='tests/fixtures/svm-reference.json'
if Path(fixture).is_file() and fixture not in paths: paths.append(fixture)
base=os.environ['NICO_SVM_BASE_COMMIT']
changed=set(subprocess.check_output(['git','diff','--name-only','-z',base,'HEAD']).decode().split('\0'))
changed.add(fixture)
items={p:(root/p).read_bytes() for p in paths if (root/p).is_file() and not p.startswith('.env') }
if (root/'.env.example').is_file():items['.env.example']=(root/'.env.example').read_bytes()
for name in ['public/privacy.html','public/terms.html','public/googled889d693a27cca76.html','wrangler.jsonc']:
    old=subprocess.check_output(['git','show',base+':'+name])
    assert items[name]==old,name
out=root/'_release'
out.mkdir(exist_ok=True)
for kind,files in [('full',items),('update',{p:d for p,d in items.items() if p in changed})]:
    target=out/('nico_shelf_v0.26.0_'+kind+'.zip')
    with ZipFile(target,'w',ZIP_DEFLATED,compresslevel=9) as z:
        for path,data in sorted(files.items()): z.writestr(path,data)
    with ZipFile(target) as z: assert z.testzip() is None
    print(target.name,len(files),target.stat().st_size)
