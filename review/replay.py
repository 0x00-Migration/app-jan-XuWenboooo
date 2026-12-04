#!/usr/bin/env python3
"""Install the same release in a fresh official guest and rerun J1–J4 with a new input."""

import argparse
import json
from pathlib import Path
import sys

from verify_evidence import verify


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "validation"))
import ui
import vm


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", help="fresh guest run ID")
    parser.add_argument("main_evidence", type=Path, help="first run's evidence directory")
    parser.add_argument("--prepared", action="store_true", help="restart the named fresh guest already installed offline")
    args = parser.parse_args()
    main = json.loads((args.main_evidence / "acceptance.json").read_text(encoding="utf-8"))
    archive, = (ROOT / "dist").glob("*linux-x86_64.tar.gz")
    digest = main["archive"]["sha256"]
    checksum_file = archive.with_name(archive.name + ".sha256")
    if checksum_file.read_text(encoding="utf-8").split()[0] != digest:
        raise RuntimeError("review must run the same frozen archive as the first guest")

    vm.configure(args.run)
    if args.prepared:
        disk = vm.runtime / "disk.qcow2"
        if not disk.is_symlink() or disk.resolve() != (vm.vm_disk / "disk.qcow2").resolve():
            raise RuntimeError("prepared VM does not point to the expected independent guest disk")
    elif vm.vm_disk.exists() or vm.runtime.exists():
        raise RuntimeError("review requires a new guest disk and runtime")
    try:
        if not args.prepared:
            vm.start()
            vm.login()
            vm.offline()
            vm.install()
        installed = json.loads((vm.evidence / "package.json").read_text(encoding="utf-8"))
        if installed["sha256"] != digest:
            raise RuntimeError("the archive verified during installation changed")
        if args.prepared:
            vm.ac("vm", "start", "--image", vm.IMAGE, "--resolution", "1280x800", "--no-gl",
                  "--headless", "--wait", "180", timeout=235)
            boot = vm.guest("cat", "/proc/sys/kernel/random/boot_id").strip()
            if installed["boot"] == boot:
                raise RuntimeError("the prepared guest did not get a new boot ID")
            phases = {"install_boot": installed["boot"], "first_application_boot": boot}
            (vm.evidence / "prepared-resume.json").write_text(json.dumps(phases, indent=2) + "\n", encoding="utf-8")
            vm.offline()
            vm.enter_desktop()
            clean = vm.user("bash", "-ec", "find ~/.local/share -name jan.sqlite3 -o -name backend.jsonl")
            if clean.strip():
                raise RuntimeError("prepared guest already ran the application")
        prompt = "Count from 101 through 160. Write each number in English on a separate line."
        if prompt == main["prompt"]:
            raise RuntimeError("choose a new replay prompt")
        ui.execute(prompt, 0.25, 128)
        result = verify(vm.evidence)
        acceptance = json.loads((vm.evidence / "acceptance.json").read_text(encoding="utf-8"))
        result["independence"] = {
            "passed": (acceptance["archive"]["sha256"] == digest
                       and acceptance["archive"]["boot"] != main["archive"]["boot"]
                       and acceptance["retainedId"] != main["retainedId"]),
            "archive_sha256": digest,
            "initial_boot": main["archive"]["boot"],
            "review_boot": acceptance["archive"]["boot"],
            "independent_prompt": prompt,
        }
        (vm.evidence / "independent-verification.json").write_text(
            json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        return 0 if all(check["passed"] for check in result.values()) else 1
    finally:
        disk = vm.runtime / "disk.qcow2"
        if disk.is_symlink() and disk.resolve() == (vm.vm_disk / "disk.qcow2").resolve():
            vm.ac("vm", "stop")
            vm.ac("vm", "status", check=False)


if __name__ == "__main__":
    sys.exit(main())
