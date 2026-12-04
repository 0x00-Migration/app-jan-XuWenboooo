"""Attach Jan's built client, its native engine, GGUF and their notices to acdev's package."""
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tarfile
import tempfile

root = Path(__file__).resolve().parents[1]
package, out = map(Path, sys.argv[1:])

def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

manifest = json.loads((package / "package.json").read_text())
source_package = json.loads((root / "app/package.json").read_text())
version = source_package["version"]
assert manifest["version"] == version, "Packaged application version must match app/package.json"
archive_name = f"jan-offline-{version}-linux-x86_64.tar.gz"
app, = manifest["acde"]["apps"]
assert app["id"] == "jan-offline" and app["backend"]["entry"] == "/app/jan-offline/backend/server.js"
declared_actions = json.loads((root / "app/acde.config.jsonc").read_text())["actions"]
assert app["actions"] == declared_actions, "Packaged actions must match their declarations"
server = package / "backend/server.js"
text = re.sub(r"(?m)^// .*?/acde-backend-[^/]+/acde-server\.mjs$", "// acde-backend/acde-server.mjs", server.read_text())
text = re.sub(r"(?m)^// .*?/app/([\w./-]+)$", r"// backend/\1", text)
server.write_text(text)
shutil.copytree(root / "frontend/dist", package / "web", dirs_exist_ok=True)
def copy_payload(src, dst):
    candidate = None
    if cache := os.environ.get("JAN_PAYLOAD_CACHE"):
        relative = Path(src).relative_to(root / "payload")
        if relative.parts[0] in {"bin","models"}:
            candidate = Path(cache) / relative
    if candidate and candidate.is_file():
        try:
            os.link(candidate, dst)
            return dst
        except OSError:
            return shutil.copyfile(candidate,dst)
    return shutil.copyfile(src,dst)

shutil.copytree(root / "payload", package / "backend/payload", copy_function=copy_payload)
model_rel = "models/qwen2.5-0.5b-instruct-q4_k_m.gguf"
if not (package / "backend/payload" / model_rel).is_file():
    target = package / "backend/payload" / model_rel
    target.parent.mkdir(exist_ok=True)
    copy_payload(root / "payload" / model_rel, target)
shutil.copytree(root / "licenses", package / "licenses")
shutil.copyfile(root / "frontend/THIRD_PARTY_NOTICES.txt", package / "licenses/FRONTEND-NOTICES.txt")
for name in ("backend/MODULE_MAPPING.md", "frontend/README.md"):
    (package / name).parent.mkdir(exist_ok=True)
    shutil.copyfile(root / name, package / name)
for rel in ("provenance.json", "build.sh", "README.md"):
    (package / "engine").mkdir(exist_ok=True)
    shutil.copyfile(root / "engine" / rel, package / "engine" / rel)
shutil.copytree(root / "engine/sources", package / "engine/sources")
for src, dst in (("scripts/install.sh","install.sh"),("README.md","README.md"),("LICENSE","LICENSE")):
    shutil.copyfile(root / src, package / dst)
exe = package / "backend/payload/bin/llama-server"
model, = (package / "backend/payload/models").glob("*.gguf")
with exe.open("rb") as f:
    h = f.read(20)
assert h[:6] == b"\x7fELF\x02\x01" and int.from_bytes(h[18:20], "little") == 62
assert digest(exe) == "b35868ee68a6713b84ff12680f890ad0d96ec5369ca1f34acda5443f68873563"
assert digest(model) == "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db"
files = sorted(p for p in package.rglob("*") if p.is_file())
sums = package / "CONTENTS.sha256"
sums.write_text("".join(f"{digest(p)}  {p.relative_to(package).as_posix()}\n" for p in files))
with tempfile.NamedTemporaryFile(dir=out, delete=False) as raw:
    tmp = Path(raw.name)
try:
    with tmp.open("wb") as raw, gzip.GzipFile(filename="", fileobj=raw, mode="wb", mtime=0, compresslevel=3) as gz, tarfile.open(fileobj=gz, mode="w|", format=tarfile.GNU_FORMAT) as archive:
        for p in sorted([*files,sums]):
            rel = p.relative_to(package).as_posix()
            if p.is_symlink():
                raise ValueError(rel)
            entry = tarfile.TarInfo(f"jan-offline/{rel}")
            entry.mode = 0o755 if p == exe or rel == "install.sh" else 0o644
            entry.size = p.stat().st_size
            with p.open("rb") as f:
                archive.addfile(entry, f)
    os.replace(tmp, out / archive_name)
finally:
    tmp.unlink(missing_ok=True)
sha = digest(out / archive_name)
(out / (archive_name + ".sha256")).write_text(f"{sha}  {archive_name}\n")
print(sha, archive_name)
