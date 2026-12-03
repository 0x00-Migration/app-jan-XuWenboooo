"""Validate the Jan source subset and materialize the redistributable GGUF when absent."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import os

root = Path(__file__).resolve().parents[1]
upstream = root / "upstream"
source = json.loads((upstream/"port-source.json").read_bytes())
tree = json.loads((upstream/"official-tree-49a84bd.json").read_bytes())
expected = {item["path"]: item["sha"] for item in tree["tree"]}
assert tree["sha"] == "49a84bdeaebdfc0f36c00f252eb638f516a48432"
for name, sha in source.items():
    blob = (upstream/"port-source"/name).read_bytes()
    digest = hashlib.sha1(f"blob {len(blob)}\0".encode()+blob).hexdigest()
    if digest != sha or sha != expected[name]:
        raise ValueError(f"Incorrect Jan blob: {name}")

provenance = json.loads((root/"engine/provenance.json").read_bytes())
model = provenance["model"]
cache = os.environ.get("JAN_PAYLOAD_CACHE")
model_path = (Path(cache) / model["path"].removeprefix("payload/")) if cache else root/model["path"]
def valid(path):
    with path.open("rb") as file:
        return path.stat().st_size == model["bytes"] and hashlib.file_digest(file, "sha256").hexdigest() == model["sha256"]
if not model_path.is_file():
    if cache:
        raise FileNotFoundError(model_path)
    model_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=model_path.parent) as tmp:
        staged = Path(tmp)/model_path.name
        for url in (model["canonical_url"],model["mirror_used_for_original_intake"]):
            result = subprocess.run(["curl","--fail","--location","--silent","--show-error",
                                     "--connect-timeout","20","--retry","2","--output",str(staged),url])
            if result.returncode == 0 and valid(staged):
                staged.replace(model_path)
                break
        else:
            raise RuntimeError("No publisher mirror supplied the locked GGUF bytes.")
if not valid(model_path):
    raise ValueError(f"Model hash or size differs: {model_path}")
print(f"Jan source files verified: {len(source)}; Qwen model: {model['sha256']}")
