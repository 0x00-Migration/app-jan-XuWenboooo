#!/usr/bin/env python3
"""Check the frozen install archive independently before replaying the desktop."""

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import tarfile


ENGINE = "backend/payload/bin/llama-server"
MODEL = "backend/payload/models/qwen2.5-0.5b-instruct-q4_k_m.gguf"
SOURCE = "engine/sources/llama-python-0.3.16.tar.gz"
EXPECTED = {
    ENGINE: (8966936, "b35868ee68a6713b84ff12680f890ad0d96ec5369ca1f34acda5443f68873563"),
    MODEL: (491400032, "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db"),
    SOURCE: (50688636, "34ed0f9bd9431af045bb63d9324ae620ad0536653740e9bb163a2e1fcb973be6"),
}
NOTICES = {
    "LICENSE",
    "licenses/FRONTEND-NOTICES.txt",
    "licenses/ENGINE-NOTICES.md",
    "licenses/llama.cpp-MIT.txt",
    "licenses/Qwen2.5-Apache-2.0.txt",
}


def demand(condition, message):
    if not condition:
        raise RuntimeError(message)


def inspect(archive_path, expected_archive):
    with archive_path.open("rb") as source:
        full_hash = hashlib.file_digest(source, "sha256").hexdigest()
    demand(full_hash == expected_archive, "archive SHA-256 did not match the release sidecar")

    files = {}
    contents = {}
    with tarfile.open(archive_path, mode="r|gz") as archive:
        for member in archive:
            name = PurePosixPath(member.name)
            demand(member.isfile() and not name.is_absolute()
                   and name.parts[0] == "jan-offline" and ".." not in name.parts, f"unexpected member {member.name}")
            rel = str(name.relative_to("jan-offline"))
            demand(rel not in files and (rel != "CONTENTS.sha256" or not contents), f"duplicate member {rel}")
            with archive.extractfile(member) as data:
                if rel == "CONTENTS.sha256":
                    entries = [line.split("  ", 1) for line in data.read().decode().splitlines()]
                    contents = {path: digest for digest, path in entries}
                    demand(len(contents) == len(entries), "duplicate manifest entry")
                else:
                    digest = hashlib.sha256()
                    while block := data.read(1024 * 1024):
                        digest.update(block)
                    files[rel] = {"bytes": member.size, "mode": oct(member.mode), "sha256": digest.hexdigest()}

    demand(contents == {path: item["sha256"] for path, item in files.items()}, "archive and contents manifest disagreed")
    for name, (size, sha256) in EXPECTED.items():
        demand(files[name]["bytes"] == size and files[name]["sha256"] == sha256,
               f"archive has unexpected bytes for {name}")
    demand(NOTICES <= files.keys(), "one or more required notices were absent")
    demand(files[ENGINE]["mode"] == "0o755", "bundled engine was missing executable mode")
    return {"archive": archive_path.name, "archive_sha256": full_hash, "archive_bytes": archive_path.stat().st_size,
            "content_checks": len(files), "retained_notices": sorted(NOTICES), "assets": {p: files[p] for p in EXPECTED},
            "passed": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("checksum", type=Path)
    args = parser.parse_args()
    sha = args.checksum.read_text(encoding="utf-8").split()[0]
    print(json.dumps(inspect(args.archive, sha), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
