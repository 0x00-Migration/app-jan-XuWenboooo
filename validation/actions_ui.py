"""Invoke the installed package with the official acdev action transport."""
import json
from ui import save
import vm

def invoke(name, args):
    raw=vm.screen("action","jan-offline",name,json.dumps(args),timeout=120)
    decoder=json.JSONDecoder()
    for i,char in enumerate(raw):
        if char!="{": continue
        try: value=decoder.raw_decode(raw[i:])[0]
        except ValueError: continue
        if isinstance(value,dict) and ("ok" in value or "output" in value or "error" in value):
            return raw,value
    raise RuntimeError(raw)

def check():
    records={}
    def run(name, args):
        raw,result=invoke(name,args)
        assert not result.get("error"),result
        records[name]=dict(input=args,output=result,raw=raw)
        save("actions-official",records)
        return result.get("output",result)
    loaded=run("load_model",{"modelId":"qwen-offline"})
    assert loaded["state"]=="ready",loaded
    created=run("create_conversation",{"title":"Official action verification"})
    ident=created["threadId"]
    renamed=run("rename_conversation",{"threadId":ident,"title":"Renamed by official action"})
    assert renamed=={"threadId":ident,"title":"Renamed by official action"}
    parameters=run("set_sampling",{"temperature":0.42,"max_tokens":24})
    assert parameters=={"temperature":0.42,"max_tokens":24},parameters
    reply=run("send_message",{"threadId":ident,"message":"What is the capital of France? Answer in one short English sentence."})
    assert "paris" in reply["response"].lower() and reply["updates"]>=2,reply
    return records
