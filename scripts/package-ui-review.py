"""Package source and the update, preserving public files and production config."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import subprocess, os, json, hashlib
root = Path.cwd()
base = os.environ["NICO_UI_BASE"]
paths = [p for p in subprocess.check_output(["git","ls-files","-z"]).decode().split("\0") if p]
files = {p:(root/p).read_bytes() for p in paths if (root/p).is_file() and (not p.startswith(".env") or p==".env.example")}
changed = {p for p in subprocess.check_output(["git","diff","--name-only","-z",base,"HEAD"]).decode().split("\0") if p}
# Also include files formatted in the CI workspace.
changed.update(p for p in subprocess.check_output(["git","diff","--name-only","-z"]).decode().split("\0") if p)
for p in ["public/privacy.html","public/terms.html","public/googled889d693a27cca76.html","wrangler.jsonc"]:
    assert files[p] == subprocess.check_output(["git","show",base+":"+p]), p+" changed"
    changed.discard(p)
out = root / "_release"
out.mkdir(exist_ok=True)
report = {"source_commit": subprocess.check_output(["git","rev-parse","HEAD"]).decode().strip(), "base_commit":base, "legal_policy":"UNRESOLVED_OPERATOR_POLICY; original legal test remains enabled", "browser":"see browser-report/report.json", "files":[]}
for kind, data in [("full",files),("update",{p:b for p,b in files.items() if p in changed or p.startswith(".")})]:
    target = out / ("nico_shelf_v0.27.1_"+kind+".zip")
    with ZipFile(target,"w",ZIP_DEFLATED,compresslevel=9) as z:
        for p,b in sorted(data.items()): z.writestr(p,b)
    with ZipFile(target) as z: assert z.testzip() is None
    report["files"].append({"filename":target.name,"bytes":target.stat().st_size,"sha256":hashlib.sha256(target.read_bytes()).hexdigest()})
baseline = {p:subprocess.check_output(["git","show",base+":"+p]) for p in paths if p not in changed and not p.startswith(".env")}
baseline.update({p:b for p,b in files.items() if p in changed or p.startswith(".")})
assert baseline == files, "update does not reconstruct source"
(out/"validation.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")
print("NICO_PACKAGE="+json.dumps(report,ensure_ascii=False))
