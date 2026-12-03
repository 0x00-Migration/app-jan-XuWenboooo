"""Run isolated Jan acceptance on the pinned official Dopame OS image using acdev/vsock."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import socket
import subprocess
import sys
import time
import tempfile
from load_monitor import GuestLoad

ROOT = Path(__file__).resolve().parents[1]
IMAGE = Path(os.environ.get("JAN_BASE_IMAGE", "/mnt/f/Dopame-Factory-Cache-1203/official-iso/dopameos-20261203T064226Z-x86_64.qcow2"))
IMAGE_SHA = "66e8c541eb6a73576ae617c936aed4e0d07a34a79828052ad016c1ec91e66fa1"
ACCOUNT = "tester"
USER_HOME = "/home/" + ACCOUNT
os.environ["PATH"] = os.environ.get("JAN_ACDEV_BIN_DIR",str(Path.home()/".acdev/bin")) + ":/opt/dopame-lab/bin:" + os.environ["PATH"]

def configure(run_id):
    if not re.fullmatch(r"[a-z0-9-]{1,32}", run_id):
        raise ValueError("Use a short lowercase run ID")
    global run, runtime, evidence, vm_disk
    run = run_id
    runtime = Path("/dev/shm") / ("jan-os-" + run)
    evidence = ROOT / "evidence" / run
    evidence.mkdir(exist_ok=True, parents=True)
    vm_disk = Path(os.environ.get("JAN_QCOW_ROOT",str(ROOT/".vm"))) / run
    os.environ.update(ACDEV_VM_DIR=str(runtime), ACDEV_VM_MEMORY="8G", ACDEV_VM_CPUS="4", ACDEV_VM_TRANSPORT="vsock")
    if (runtime / "jan-cid").exists():
        os.environ["ACDEV_VM_CID"] = (runtime / "jan-cid").read_text().strip()
    if (runtime / "login-fixture").exists():
        os.environ["ACDEV_VM_PASSWORD"] = (runtime / "login-fixture").read_text().strip()

def call(*argv, source=None, timeout=180, check=True, log="operations.log", accepted=(0,)):
    args = list(map(str, argv))
    result = subprocess.run(args, input=source, capture_output=True, text=True, timeout=timeout)
    with (evidence / log).open("a", encoding="utf-8") as stream:
        stream.write(f"\n{time.time():.3f} $ {shlex.join(args)}\n")
        if source is not None:
            stream.write(source + "\n")
        stream.write(result.stdout + result.stderr + f"\nexit={result.returncode}\n")
    if check and result.returncode not in accepted:
        raise RuntimeError(f"{args[:3]} returned {result.returncode}: {(result.stderr + result.stdout)[-1800:]}")
    return result.stdout

def ac(*args, **kwargs):
    transport = os.environ.get("JAN_VM_ACDEV") if args and args[0] == "vm" else None
    return call(transport or "acdev", *args, **kwargs)

def guest(*argv, **kwargs):
    return ac("vm", "run", "--", shlex.join(map(str, argv)), **kwargs)

def user(*argv, **kwargs):
    return guest("runuser", "-u", ACCOUNT, "--", "env", "HOME="+USER_HOME, "XDG_DATA_HOME="+USER_HOME+"/.local/share", *argv, **kwargs)

def screen(*args, **kwargs):
    return ac(*args, "--session", "vm", **kwargs)

def start():
    if vm_disk.exists() or runtime.exists():
        raise RuntimeError("A fresh run ID is required")
    before = call("ps", "-C", "qemu-system-x86_64", "-o", "pid,etimes,time,rss,cmd", check=False)
    assert re.search(r"\b1\.2\.3\b",ac("--version"))
    if transport := os.environ.get("JAN_VM_ACDEV"):
        call(transport,"--version")
    (evidence / "other-vms-at-start.txt").write_text(before)
    sha = call("sha256sum", IMAGE).split()[0]
    assert sha == IMAGE_SHA, sha
    vm_disk.mkdir(parents=True, exist_ok=False)
    runtime.mkdir(mode=0o700)
    (runtime / "jan-cid").write_text(str(200000 + secrets.randbelow(1000000000)))
    configure(run)
    disk = (vm_disk / "disk.qcow2").resolve()
    call("qemu-img", "create", "-f", "qcow2", "-F", "qcow2", "-b", IMAGE, disk)
    (runtime / "disk.base").write_text(str(IMAGE) + "\n")
    (runtime / "disk.qcow2").symlink_to(disk)
    ac("vm", "start", "--image", IMAGE, "--resolution", "1280x800", "--3d", "off", "--audio", "none",
       "--headless", "--wait", "180", timeout=235)
    status=ac("vm", "status")
    command=runtime/"logs/qemu.cmd"
    if command.is_file():
        (evidence/"command.txt").write_text(command.read_text())
    elif pid := re.search(r"\bpid (\d+)",status):
        args=Path(f"/proc/{pid[1]}/cmdline").read_bytes().decode().rstrip("\0").split("\0")
        (evidence/"command.txt").write_text(shlex.join(args)+"\n")
    (evidence / "chain.json").write_text(call("qemu-img", "info", "--force-share", "--backing-chain", "--output=json", disk))
    guest("bash", "-ec", "id tester; cat /etc/os-release /proc/sys/kernel/random/boot_id; nproc; grep MemTotal /proc/meminfo; uname -m; df -h /home; command -v bun acdev acdert python3 || true")

def offline():
    # Disconnect virtio ethernet inside this disposable guest. acdev remains connected over vsock.
    guest("bash", "-ec", """touch /run/jan-offline-interfaces
    for n in /sys/class/net/*; do
        if [ -L "$n/device/driver" ] && [ "$(basename "$(readlink -f "$n/device/driver")")" = virtio_net ]; then
          device=$(basename "$(readlink -f "$n/device")")
          printf '%s\n' "$device" >> /run/jan-offline-interfaces
          printf '%s\n' "$device" > "$n/device/driver/unbind"
        fi
    done
    ls /sys/class/net; ip -j address; ip -j route; ip -6 route
    test "$(ls /sys/class/net)" = lo
    ! ip route get 1.1.1.1
    ! ip -6 route get 2606:4700:4700::1111""")

def online():
    # The Dopa platform can need a remote provider. Only restore the Jan guest NICs removed above.
    guest("bash","-ec", """while read -r device; do
     case "$device" in virtio[0-9]*) ;; *) exit 2 ;; esac
     if [ ! -L "/sys/bus/virtio/devices/$device/driver" ]; then
       printf '%s\n' "$device" >/sys/bus/virtio/drivers/virtio_net/bind
     fi
    done </run/jan-offline-interfaces
    ip link; ip route""")

def console_login():
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
        sock.settimeout(6)
        sock.connect(str(runtime / "run/qmp.sock"))
        with sock.makefile("rw", encoding="utf-8") as stream:
            assert "QMP" in json.loads(stream.readline())
            def qmp(name, **params):
                stream.write(json.dumps(dict(execute=name, arguments=params))+"\n")
                stream.flush()
                while True:
                    item = json.loads(stream.readline())
                    if "error" in item:
                        raise RuntimeError(str(item))
                    if "return" in item: return
            def click(x, y):
                qmp("input-send-event", events=[{"type":"abs","data":{"axis":a,"value":round(v*32767/s)}} for a,v,s in (("x",x,1279),("y",y,799))])
                time.sleep(.15)
                for down in (True,False):
                    qmp("input-send-event", events=[{"type":"btn","data":{"down":down,"button":"left"}}])
                    time.sleep(.12)
            def key(*keys):
                qmp("send-key", keys=[dict(type="qcode",data=k) for k in keys], **{"hold-time":40})
                time.sleep(.1)
            qmp("qmp_capabilities")
            click(367,405)
            click(427,503)
            key("ctrl","a")
            for ch in os.environ.get("ACDEV_VM_PASSWORD", "dopame-dev"):
                key("minus" if ch == "-" else ch)
            click(965,503)

def login():
    finish_login()

def finish_login():
    guest("bash","-ec","id tester; command -v acdev acdert bun; systemctl is-active greetd")
    ac("vm","login",ACCOUNT,timeout=45)
    enter_desktop()

def enter_desktop():
    deadline=time.monotonic()+75
    wake_clicked=False
    while time.monotonic()<deadline:
        try:
            desktop=screen("inspect","--window","w0",check=False,timeout=12)
            if 'button "应用"' in desktop:
                guest("loginctl","list-sessions")
                return
            wake=re.search(r'(?:button|clickable) "开机".*\[(w0\.\d+)\]',desktop)
            if wake and not wake_clicked:
                screen("act",wake[1],"click",timeout=12)
                wake_clicked=True
        except subprocess.TimeoutExpired:
            pass
        time.sleep(1)
    raise RuntimeError("Dopame desktop login did not finish")

def reboot():
    previous = guest("cat","/proc/sys/kernel/random/boot_id").strip()
    ac("vm","stop")
    ac("vm","start","--image",IMAGE,"--resolution","1280x800","--3d","off","--audio","none",
       "--headless","--wait","180",timeout=235)
    current = guest("cat","/proc/sys/kernel/random/boot_id").strip()
    assert previous != current
    finish_login()
    offline()
    return dict(before=previous, after=current)

def install(guest_archive=None):
    archive, = (ROOT / "dist").glob("*linux-x86_64.tar.gz")
    archive_sha = call("sha256sum",archive).split()[0]
    # Keep the incoming archive and extraction transient. install.sh copies all files
    # to the user's permanent package store, verified there and used after a reboot.
    work="/dev/shm/jan-accept"
    user("mkdir","-p",work)
    user("test","!","-e",USER_HOME+"/.local/share/acde/packages/jan-offline")
    clean = user("bash","-ec","if test -d ~/.local/share; then find ~/.local/share -name jan.sqlite3 -o -name backend.jsonl; fi")
    assert not clean.strip(), clean
    if guest_archive:
        user("ln","-s",guest_archive,work+"/release.tar.gz")
    else:
        transfer=Path(os.environ.get("JAN_INSTALL_ARCHIVE", str(archive)))
        if transfer != archive:
            assert call("sha256sum",transfer).split()[0] == archive_sha
        ac("vm","push",transfer,work+"/release.tar.gz",timeout=1200)
    assert user("sha256sum",work+"/release.tar.gz").split()[0] == archive_sha
    user("bash","-ec",f"cd {work}; tar -xzf release.tar.gz; sh jan-offline/install.sh",timeout=600)
    installed=USER_HOME+"/.local/share/acde/packages/jan-offline"
    user("bash","-ec",f"cd {installed}; sha256sum -c CONTENTS.sha256; test -x backend/payload/bin/llama-server")
    (evidence/"package.json").write_text(json.dumps(dict(sha256=archive_sha, filename=archive.name, installed=installed, uid=user("id","-u").strip(),boot=guest("cat","/proc/sys/kernel/random/boot_id").strip()),indent=2))

def probe():
    transfer = os.environ.get("JAN_PROBE_TRANSFER")
    tarball = Path(transfer) if transfer else ROOT / ".vm" / "engine-test.tar"
    entries = [ROOT/"probe/probe_engine.py", *[p for p in (ROOT/"payload").rglob("*") if p.is_file()]]
    if not transfer and (not tarball.is_file() or max(p.stat().st_mtime for p in entries) > tarball.stat().st_mtime):
        call("tar","-cf",tarball,"-C",ROOT,"payload","probe/probe_engine.py")
    work="/home/dopame/engine-test"
    user("mkdir","-p",work)
    ac("vm","push",tarball,work+"/input.tar",timeout=1200)
    user("tar","-xf",work+"/input.tar","-C",work)
    user("chmod","755",work+"/payload/bin/llama-server")
    measure()

def measure():
    work="/home/dopame/engine-test"
    offline()
    python = user("sh","-c","command -v python3 || true").strip()
    python_env = []
    if not python:
        # The base desktop image has Bun but does not ship the developer test interpreter.
        # Supply the host's matching Linux x86_64 CPython plus its own stdlib, for QA only.
        if not Path("/usr/bin/python3.12").is_file():
            raise RuntimeError("Provide Ubuntu 24.04 python3.12 to build the offline probe runtime")
        with tempfile.TemporaryDirectory() as tmp:
            archive=Path(tmp)/"qa-python.tgz"
            call("tar","-czf",archive,"--exclude=__pycache__","-C","/usr","bin/python3.12","lib/python3.12","share/doc/python3.12/copyright")
            ac("vm","push",archive,work+"/qa-python.tgz")
        user("mkdir","-p",work+"/qa")
        user("tar","-xzf",work+"/qa-python.tgz","-C",work+"/qa")
        python=work+"/qa/bin/python3.12"
        python_env=[f"PYTHONHOME={work}/qa"]
        user("ldd",python)
    user("env",*python_env,python,"--version")
    info = user("bash","-ec","id; ls /sys/class/net; ip route; nproc; grep MemTotal /proc/meminfo; cat /etc/os-release /proc/sys/kernel/random/boot_id")
    (evidence/"probe-environment.txt").write_text(info)
    call("ps","-C","qemu-system-x86_64","-o","pid,pcpu,rss,args",log="measurement-host.log")
    with GuestLoad(runtime,evidence/"measurement-load.json"):
        user("env",*python_env,"bash","-ec",f"cd {work}; install -d -m 700 app-data; test -z \"$(ls -A app-data)\"; ACDE_APP_DATA={work}/app-data {shlex.quote(python)} probe/probe_engine.py --require-offline --root . --output result",check=False)
    ac("vm","pull",work+"/result",evidence,timeout=120)
    assert json.loads((evidence/"result/result.json").read_text())["passed"], "probe failed, see result.json"

if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("run")
    p.add_argument("step",choices=["start","probe","measure","login","finish_login","install","offline","reboot","stop"])
    a=p.parse_args()
    configure(a.run)
    if a.step=="stop":
        assert (runtime/"disk.qcow2").resolve() == (vm_disk/"disk.qcow2").resolve()
        ac("vm","stop")
        ac("vm","status")
    else:
        globals()[a.step]()
