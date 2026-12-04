"""Invoke the installed package with the official acdev action transport."""
import json
from ui import save
import vm

def invoke(name, args, *, expect_error=False):
    raw=vm.screen("action","jan-offline",name,json.dumps(args),timeout=120,check=not expect_error)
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
    def run(name, args, *, label=None):
        raw,result=invoke(name,args)
        assert not result.get("error"),result
        records[label or name]=dict(input=args,output=result,raw=raw)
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
    models = run("list_models", {})["models"]
    assert any(model["modelId"] == "qwen-offline" and model["loaded"] for model in models), models
    kept = run("read_conversation", {"threadId": ident})
    assert kept["title"] == renamed["title"]
    assert kept["messages"][-1] == {"role": "assistant", "content": reply["response"]}
    assert (kept["temperature"], kept["max_tokens"]) == (0.42, 24)
    throwaway = run("create_conversation", {"title": "Official action disposable test"}, label="create_disposable")
    doomed = throwaway["threadId"]
    assert doomed != ident
    deleted = run("delete_conversation", {"threadId": doomed})
    assert deleted == {"threadId": doomed, "deleted": True}
    raw, absence = invoke("read_conversation", {"threadId": doomed}, expect_error=True)
    assert absence.get("error", {}).get("code") == "jan_action_failed", absence
    records["read_deleted_conversation"] = dict(input={"threadId": doomed}, output=absence, raw=raw)
    save("actions-official", records)
    return records
