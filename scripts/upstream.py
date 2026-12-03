"""Materialize the complete pinned Jan source tree from the verified codeload ZIP."""
import hashlib
import json
import os
from pathlib import Path
import tempfile
import zipfile

upstream = Path(__file__).resolve().parents[1] / "upstream"
lock = json.loads((upstream / "verified-source.json").read_text())
root = "jan-" + lock["commit"]
target = upstream / root
tree = json.loads((upstream / "official-tree-49a84bd.json").read_text())
if tree["truncated"] or tree["sha"] != lock["commit"]:
    raise ValueError("Git tree does not match the upstream lock")

def valid_checkout():
    if not target.is_dir():
        return False
    for item in tree["tree"]:
        if item["type"] != "blob": continue
        file = target / item["path"]
        if not file.is_file() or file.stat().st_size != item["size"]:
            return False
    return True

if not valid_checkout():
    archive = upstream / lock["archive"]
    with archive.open("rb") as stream:
        assert hashlib.file_digest(stream,"sha256").hexdigest() == lock["archiveSha256"]
    if target.exists():
        raise RuntimeError(f"Incomplete local tree at {target}; use a fresh source directory.")
    with tempfile.TemporaryDirectory(dir=upstream) as tmp, zipfile.ZipFile(archive) as z:
        for item in tree["tree"]:
            if item["type"] != "blob": continue
            out = Path(tmp)/root/item["path"]
            out.parent.mkdir(parents=True, exist_ok=True)
            data = z.read(root + "/" + item["path"])
            sha = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
            if sha != item["sha"]: raise ValueError(item["path"])
            out.write_bytes(data)
            out.chmod(int(item["mode"], 8) & 0o777)
        os.replace(Path(tmp)/root, target)
print(root)
