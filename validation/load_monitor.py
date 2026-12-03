"""Sample competing QEMU processes around an official-guest inference measurement."""
import json
import os
from pathlib import Path
import time
import threading

class GuestLoad:
    def __init__(self, runtime, output):
        self.own = int((runtime / "run/qemu.pid").read_text())
        self.output = output
        self.stop = threading.Event()
        self.thread = None
        self.previous = None
        self.samples = []

    def sample(self):
        procs = {}
        for path in Path("/proc").glob("[0-9]*/stat"):
            try:
                line=path.read_text()
                pid=int(path.parent.name)
                name, fields=line.split(" (",1)[1].rsplit(") ",1)
                if not name.startswith("qemu-system") or pid==self.own: continue
                f=fields.split()
                procs[str(pid)]={"ticks":int(f[11])+int(f[12]),"rssKiB":int(f[21])*os.sysconf("SC_PAGE_SIZE")//1024}
            except (OSError, ValueError, IndexError):
                continue
        now=time.monotonic()
        current={"monotonic":now,"epoch":time.time(),"otherGuests":procs}
        if self.previous:
            prev=self.previous
            used=sum(max(0,p["ticks"]-prev["otherGuests"].get(pid,p)["ticks"]) for pid,p in procs.items())
            current["otherCpuCores"]=used/os.sysconf("SC_CLK_TCK")/(now-prev["monotonic"])
        info=Path("/proc/meminfo").read_text().splitlines()
        current["memAvailableKiB"]=int(next(v for v in info if v.startswith("MemAvailable:")).split()[1])
        current["memoryPressure"]=Path("/proc/pressure/memory").read_text().strip()
        self.previous=current
        self.samples.append(current)
        return current

    def __enter__(self):
        good=0
        self.sample()
        while good<3:
            time.sleep(1)
            row=self.sample()
            good=good+1 if row["otherCpuCores"]<.4 and row["memAvailableKiB"]>1_500_000 else 0
        self.start_index=len(self.samples)
        def record():
            while not self.stop.wait(1): self.sample()
        self.thread=threading.Thread(target=record,daemon=True)
        self.thread.start()
        return self

    def __exit__(self,*args):
        self.stop.set()
        self.thread.join()
        self.sample()
        self.output.write_text(json.dumps({"qemuPid":self.own,"startIndex":self.start_index,"samples":self.samples},indent=2))
