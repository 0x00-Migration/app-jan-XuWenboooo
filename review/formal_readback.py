"""Independently recompute the two formal desktop passes from captured DOM and engine data."""
import argparse
from datetime import datetime
import json
from pathlib import Path


def read(path):
    return json.loads(path.read_bytes())


def require(value, explanation):
    if not value:
        raise ValueError(explanation)


def check(root, pack):
    result=read(root/"acceptance.json")
    events=[json.loads(x) for x in (root/"backend.jsonl").read_bytes().splitlines()]
    require(result["archive"]["sha256"]==pack,"archive digests differ")
    require(result["reboot"]["before"]!=result["reboot"]["after"],"missing real reboot")
    retained=result["retainedId"]
    deleted=result["deletedId"]
    require(result["rowsAfterReboot"]==[r for r in result["rowsAfterReboot"] if r["id"]!=deleted],"deleted item reappeared")
    require(any(r["id"]==retained and r["title"]==result["title"] for r in result["rowsAfterReboot"]),"renamed item absent")
    require(any(m["body"]==result["prompt"] for m in result["restored"]),"saved prompt absent")
    require(any(e["event"]=="thread_deleted" and e.get("threadId")==deleted for e in events),"no real deletion")
    require(any(e["event"]=="model_ready" for e in events),"embedded model never became ready")
    require(len({e["launchId"] for e in events if e["event"]=="app_started"})>=2,"no process restart")
    stats={}
    for name,ident in (("long",retained),("short",deleted)):
        done,=[e for e in events if e["event"]=="generation_finished" and e.get("threadId")==ident
               and e.get("status")=="completed"]
        es=[e for e in events if e.get("generationId")==done["generationId"]]
        terminal,=[e for e in es if e["event"]=="engine_chunk" and e.get("finishReason")]
        slot,=[e for e in es if e["event"]=="engine_slot_parameters"]
        wall=datetime.fromisoformat(terminal["at"]).timestamp()*1000
        frames=read(root/(name+"-frontend.json"))
        require(frames[-1]["state"]=="completed","DOM terminal state missing")
        native=sum(1 for e in es if e["event"]=="engine_chunk" and e.get("contentCharacters",0)>0)
        updates=len({f["text"] for f in frames if f.get("status")=="generating" and f["wallMs"]<wall and f["text"].strip()})
        require(native>=2,"missing native deltas")
        if name=="long":
            require(updates>=2,"missing distinct DOM updates before engine terminal")
            require(frames[-1]["text"] in {m["body"] for m in result["restored"]},"assistant body changed across reboot")
        stats[name]=dict(updates=updates,native=native,requested=slot["params"]["max_tokens"],
                         temperature=slot["params"]["temperature"],actual=done["usage"]["completion_tokens"],
                         finish=done["finishReason"])
    require(stats["long"]["temperature"]==stats["short"]["temperature"],"sampling comparison was confounded")
    require(stats["long"]["actual"]>4 and stats["short"]["requested"]==stats["short"]["actual"]==4
            and stats["short"]["finish"]=="length","native token cap did not take effect")
    require(.001<abs(float(result["previousSettings"]["temperature"])-stats["long"]["temperature"]),"initial UI temperature did not change")
    return stats


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("evidence",type=Path)
    root=p.parse_args().evidence
    identity=read(root/"dual-pass.json")
    package=identity["archive"]["sha256"]
    receipt=read(root/"pass-2/reused-data.json")
    first=read(root/"pass-1/acceptance.json")
    require(receipt["retained"]["id"]==first["retainedId"] and receipt["savedSettings"]["max_tokens"]==4,
            "second pass did not reuse its predecessor's data")
    output={name:check(root/name,package) for name in ("pass-1","pass-2")}
    print(json.dumps(dict(identity=identity,reuse=receipt,checks=output),indent=2,ensure_ascii=False))

if __name__=="__main__":
    main()
