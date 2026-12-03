"""Check the complete source delivery against its working files and the pinned Jan tree."""
import hashlib
import json
from pathlib import Path
import sys
import tarfile

root=Path(__file__).resolve().parents[1]
archive=Path(sys.argv[1])
lock=json.loads((root/"upstream/verified-source.json").read_bytes())
required={"README.md","LICENSE","scripts/install.sh","scripts/build.sh","scripts/upstream.py","scripts/pack.py",
          "frontend/README.md","frontend/bun.lock","frontend/build.mjs","frontend/src/chat.tsx",
          "frontend/src/official-actions.ts","frontend/src/workbench.tsx","backend/server.ts","backend/app.ts","backend/MODULE_MAPPING.md",
          "backend/process-session.mjs","backend/generation-stream.ts","backend/unit.test.ts","engine/provenance.json",
          "payload/bin/llama-server","payload/models/qwen2.5-0.5b-instruct-q4_k_m.gguf",
          "probe/probe_engine.py","validation/ui.py","validation/vm.py","validation/formal.py","review/replay.py",
          "upstream/port-source.json","upstream/"+lock["archive"]}
seen=set()
with tarfile.open(archive,"r|gz") as tar:
    for entry in tar:
        if not entry.name.startswith("jan-source/") or not entry.isfile(): raise ValueError(entry.name)
        rel=entry.name[len("jan-source/"):]
        p=root/rel
        if ".." in Path(rel).parts or rel in seen or "node_modules" in p.parts: raise ValueError(rel)
        if entry.size!=p.stat().st_size: raise ValueError("File size differs: "+rel)
        with tar.extractfile(entry) as f, p.open("rb") as expected:
            left=hashlib.sha256()
            while chunk:=f.read(1024*1024): left.update(chunk)
            right=hashlib.file_digest(expected,"sha256")
        if left.digest()!=right.digest(): raise ValueError("Source differs: "+rel)
        if rel=="upstream/"+lock["archive"] and left.hexdigest()!=lock["archiveSha256"]: raise ValueError("Jan lock")
        seen.add(rel)
missing=required-seen
if missing: raise ValueError(sorted(missing))
print(json.dumps({"archive":archive.name,"verifiedMembers":len(seen),"completeJanTree":lock,"nativeEngineSource":"engine/sources/llama-python-0.3.16.tar.gz"},ensure_ascii=False,indent=2))
