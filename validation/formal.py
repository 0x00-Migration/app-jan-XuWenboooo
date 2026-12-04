"""Run the December official image, with two passes on one install and retained data."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil

import vm
from ui import Jan, execute, save, tid, wait, inspect_engine
from workbench_ui import check as check_workbench
from actions_ui import check as check_actions
from dopa_ui import check as check_dopa
from rebuild_guest import rebuild

def second_pass(first):
    ui=Jan()
    ui.open()
    row=next(row for row in ui.rows() if row["id"]==first["retainedId"])
    assert row["title"]==first["title"]
    assert not any(row["id"]==first["deletedId"] for row in ui.rows())
    persisted=ui.js("fetch('/api/settings').then(r=>r.json())")
    previous=next(iter(first["engine"].values()))["slot"]["params"]["temperature"]
    assert abs(persisted["temperature"]-previous)<.001 and persisted["max_tokens"]==4,persisted
    ui.click("models-nav")
    ui.click("model-load")
    ui.state("model-status","ready")
    ui.click("thread-open",tid("thread-row")+f'[data-thread-id="{row["id"]}"]')
    wait(lambda:ui.exists("chat-input"),"previously saved conversation")
    bodies=ui.js("[...document.querySelectorAll('[data-testid=message-content]')].map(x=>x.innerText)")
    assert bodies==[m["body"] for m in first["restored"]],bodies
    previous_prompt="Continue the list with the next number."
    rows=ui.generate(previous_prompt,"retained-followup")
    assert rows[-1]["text"].strip()
    events=inspect_engine("reuse-")
    followup=next(e for e in reversed(events) if e.get("threadId")==row["id"] and e["event"]=="engine_slot_parameters")
    assert followup["params"]["max_tokens"]==4 and abs(followup["params"]["temperature"]-previous)<.001,followup
    save("reused-data",dict(retained=row, deleted=first["deletedId"], savedSettings=persisted,
         previousBodies=bodies, freshAssistant=rows[-1]["text"], engineSlot=followup))
    vm.screen("act",ui.window,"close",check=False)
    wait(lambda:not ui.find_window(),"close retained conversation")
    # Restart the process chain before exercising four items again.
    vm.reboot()
    execute("Write the numbers from one through one hundred in English, one number per line.",.5,96)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run")
    parser.add_argument("--commit",required=True)
    parser.add_argument("--prepared",action="store_true",help="Continue with this isolated boot already logged in")
    args=parser.parse_args()
    vm.configure(args.run)
    root=vm.evidence
    try:
        if not args.prepared:
            vm.start()
            vm.login()
        guest_package=None
        if assets := os.environ.get("JAN_GUEST_BUILD_INPUTS"):
            try:
                asset_dir=Path(assets)
                source={n:asset_dir/n for n in ("source.tar","acdev-sdk.tar","build-tools.tar")}
                if frontend := os.environ.get("JAN_GUEST_FRONTEND_DEPOT_ARCHIVE"):
                    source["frontend-depot.tar.gz"]=Path(frontend)
                archive,=(vm.ROOT/"dist").glob("*linux-x86_64.tar.gz")
                preferred,actual=rebuild(source,archive.with_name(archive.name+".sha256").read_text().split()[0])
                if actual==archive.with_name(archive.name+".sha256").read_text().split()[0]:
                    guest_package=preferred
            except Exception as error:
                save("guest-rebuild-error",dict(error=str(error)))
        vm.offline()
        vm.install(guest_package)
        for name in ("pass-1","pass-2"):
            target=root/name
            target.mkdir()
            shutil.copyfile(root/"package.json",target/"package.json")
        vm.evidence=root/"pass-1"
        execute("Count from one to one hundred in English. Write the numbers in order, one per line.",.35,96)
        first=json.loads((vm.evidence/"acceptance.json").read_bytes())
        ui=Jan()
        active=ui.find_window()
        vm.screen("act",active,"close",check=False)
        wait(lambda:not ui.find_window(),"first-pass application closed")
        vm.reboot()
        vm.evidence=root/"pass-2"
        second_pass(first)
        second=json.loads((vm.evidence/"acceptance.json").read_bytes())
        assert first["archive"]["sha256"]==second["archive"]["sha256"] and first["retainedId"]!=second["retainedId"]
        vm.evidence=root
        save("dual-pass",dict(commit=args.commit,imageSha=vm.IMAGE_SHA,archive=first["archive"],
                              first=first["passed"],second=second["passed"],reuse="pass-2/reused-data.json"))
        ui=Jan()
        ui.window=ui.find_window()
        ui.web=next(row.split()[0] for row in vm.screen("webs").splitlines() if "jan-offline" in row)
        ui.click("models-nav")
        if ui.value("model-status","dataset.state")!="ready":
            ui.click("model-load")
            ui.state("model-status","ready")
        if not any(row["title"]==second["title"] for row in ui.rows()):
            raise RuntimeError("Second pass lost its conversation")
        def dopa():
            vm.online()
            check_dopa()
        for name,check in (("workbench",lambda:check_workbench(ui,second["title"])),
                           ("actions",check_actions),("dopa",dopa)):
            try:
                check()
            except Exception as error:
                save(name+"-attempt-error",dict(error=str(error)))
    finally:
        vm.evidence=root
        if (vm.runtime/"disk.qcow2").is_symlink():
            vm.ac("vm","stop",check=False)
            vm.ac("vm","status",check=False)

if __name__=="__main__":
    main()
