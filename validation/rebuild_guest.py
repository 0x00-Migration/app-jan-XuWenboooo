"""Run a source rebuild with the staged SDK on the target image."""
import argparse
import hashlib
import json
from pathlib import Path
import vm

def rebuild(source_bundle, expected):
    work=vm.USER_HOME+"/jan-source-rebuild"
    vm.user("mkdir","-p",work)
    for name,path in source_bundle.items():
        target=work+"/"+name
        vm.ac("vm","push",path,target,timeout=1800)
        with path.open("rb") as f:
            sha=hashlib.file_digest(f,"sha256").hexdigest()
        assert vm.user("sha256sum",target).split()[0]==sha
    script = """
        set -eu
        cd "$1"
        tar -xf source.tar
        tar -xf acdev-sdk.tar
        cd source
        export JAN_ACDEV_BIN_DIR="$1/sdk/bin"
        export PATH="$JAN_ACDEV_BIN_DIR:$PATH"
        acdev --version
        bun --version
        python3 --version
        bash scripts/build.sh
    """
    vm.user("bash","-ec",script,"--",work,timeout=1800)
    file="jan-offline-0.8.8-dopame.2-linux-x86_64.tar.gz"
    output=vm.user("sha256sum",work+"/source/dist/"+file).split()[0]
    record=dict(guest=vm.guest("cat","/etc/os-release"),sha256=output,reference=expected,identical=output==expected)
    (vm.evidence/"guest-source-rebuild.json").write_text(json.dumps(record,indent=2))
    return work+"/source/dist/"+file,output

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("run")
    p.add_argument("source_bundle",type=Path)
    p.add_argument("sdk_bundle",type=Path)
    p.add_argument("expected")
    a=p.parse_args()
    vm.configure(a.run)
    rebuild({"source.tar":a.source_bundle,"acdev-sdk.tar":a.sdk_bundle},a.expected)
