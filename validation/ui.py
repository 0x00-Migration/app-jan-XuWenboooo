"""Observe J1–J4 through the installed Jan window on a clean, offline Dopame desktop."""
import argparse
from datetime import datetime
import json
from pathlib import Path
import re
import time

import vm

def wait(fn, label, timeout=40):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        try:
            value = fn()
            if value: return value
        except (LookupError, RuntimeError, ValueError) as err:
            last = err
        time.sleep(.25)
    raise RuntimeError(f"Timed out waiting for {label}: {last}")

def save(name, value):
    (vm.evidence / (name + ".json")).write_text(json.dumps(value, indent=2, ensure_ascii=False)+"\n")

def tid(value):
    return f'[data-testid="{value}"]'

class Jan:
    def __init__(self):
        self.window = None
        self.web = None

    def find_window(self):
        match = re.search(r'^- window .*\[app=jan-offline\].*\[(w\d+)\]$', vm.screen("inspect","--all"), re.M)
        return match and match[1]

    def open(self):
        assert not self.find_window(), "An existing Jan window is open"
        vm.screen("eval", "desktop", 'import("acde:packages").then(m => m.packages.refresh())')
        def control(role, name):
            text = vm.screen("inspect","--window","w0")
            match = re.search(rf'^\s+- {role} "{re.escape(name)}".*\[(w0\.\d+)\]',text,re.M)
            return match and match[1]
        if 'dialog "应用"' not in vm.screen("inspect","--window","w0"):
            vm.screen("act", wait(lambda:control("button","应用"),"applications button"), "click")
        vm.screen("act", wait(lambda:control("textbox","搜索"),"application search"),"settext","Jan")
        vm.screen("act", wait(lambda:control("listitem","Jan"),"Jan launcher entry"),"click")
        self.window=wait(self.find_window,"Jan window")
        vm.screen("act",self.window,"focus")
        vm.screen("act",self.window,"fill",check=False)
        def find_web():
            for row in vm.screen("webs").splitlines():
                parts=row.split()
                if len(parts)>=4 and parts[2]=="jan-offline" and parts[3]==self.window[1:]:
                    return parts[0]
        self.web=wait(find_web,"Jan web view")
        wait(lambda:self.exists("models-nav"),"Jan model navigation")

    def js(self, expr):
        return json.loads(vm.screen("eval",self.web,"-",source=expr))

    def sel(self,selector):
        return self.js(f"Boolean(document.querySelector({json.dumps(selector)}))")

    def exists(self, name):
        return self.sel(tid(name))

    def ref(self,selector):
        out=vm.screen("query",selector,"--window",self.window,check=False)
        match=re.search(r'\[(w\d+\.\d+)\]',out)
        return match and match[1]

    def click(self,name, parent=""):
        return vm.screen("act",wait(lambda:self.ref((parent+" " if parent else "")+tid(name)),name),"click")

    def fill(self,name,value):
        ref=wait(lambda:self.ref(tid(name)),name)
        if name in ("chat-input","thread-name","compare-prompt","private-text","budget-draft"):
            vm.screen("act",ref,"settext",str(value))
            if self.value(name,"value")==str(value): return
        vm.screen("act",ref,"click")
        vm.screen("act",ref,"key","ctrl+a")
        vm.screen("act",ref,"type",str(value))

    def value(self,name,prop):
        return self.js(f"document.querySelector({json.dumps(tid(name))})?.{prop} ?? null")

    def state(self,name,wanted):
        return wait(lambda:self.value(name,"dataset.state")==wanted, name+"="+wanted,timeout=240)

    def snap(self,label):
        vm.ac("vm","screenshot",vm.evidence/(label+".png"))

    def settings(self,temp,cap):
        if not self.exists("settings-save"): self.click("parameters-toggle")
        wait(lambda:self.value("setting-temperature","value") not in ("",None) and
             self.value("setting-max-tokens","value") not in ("",None),"loaded sampling parameters")
        previous = {k:self.value("setting-"+k,"value") for k in ("temperature","max-tokens")}
        self.fill("setting-temperature",temp)
        self.fill("setting-max-tokens",cap)
        self.click("settings-save")
        self.state("settings-status","saved")
        if self.exists("settings-save"): self.click("parameters-toggle")
        return previous

    def rows(self):
        return self.js("""[...document.querySelectorAll('[data-testid="thread-row"]')].map(e=>({id:e.dataset.threadId,title:e.querySelector('[data-testid="thread-open"]').innerText}))""")

    def create(self):
        before={r["id"] for r in self.rows()}
        self.click("new-chat")
        return wait(lambda: next((r["id"] for r in self.rows() if r["id"] not in before),None),"new conversation")

    def generate(self,prompt,label):
        self.js("""(() => {
          const samples=[];
          globalThis.janObserver?.disconnect();
          function sample(){
            const m=[...document.querySelectorAll('[data-testid="chat-message"][data-role="assistant"]')].at(-1);
            const view=m?.querySelector('[data-testid="message-content"]');
            const row={wallMs:Date.now(),monoMs:performance.now(),state:document.querySelector('[data-testid="generation-status"]')?.dataset.state,status:m?.dataset.status,text:view?.innerText||''};
            const last=samples.at(-1);
            if (!last || last.state!==row.state || last.status!==row.status || last.text!==row.text) samples.push(row);
          }
          globalThis.janObserver=new MutationObserver(sample);
          janObserver.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['data-state','data-status']});
          globalThis.janObservations=samples;sample();return true;
        })()""")
        self.fill("chat-input",prompt)
        self.click("send-message")
        self.state("generation-status","completed")
        samples=self.js("globalThis.janObservations")
        save(label+"-frontend",samples)
        assert samples[-1]["text"].strip()
        return samples

def inspect_engine(prefix=""):
    path=vm.user("bash","-ec","find ~/.local/share -path '*/jan/backend.jsonl' -print").strip()
    assert path.startswith(vm.USER_HOME+"/") and path.count("\n")==0,path
    native_events=vm.evidence/(prefix+"backend.jsonl")
    vm.ac("vm","pull",path,native_events)
    vm.ac("vm","pull",str(Path(path).parent/"llama-server.log"),vm.evidence/(prefix+"llama-server.log"))
    return [json.loads(x) for x in native_events.read_text().splitlines()]

def execute(prompt,temp,cap):
    ui=Jan()
    ui.open()
    initial=ui.window
    ui.click("models-nav")
    card=wait(lambda:ui.value("model-card","innerText"),"bundled model file")
    ui.snap("01-model-discovery")
    ui.click("model-load")
    ui.state("model-status","ready")
    ui.snap("02-model-loaded")
    ui.click("chat-nav")
    one=ui.create()
    prior = ui.settings(temp,cap)
    assert abs(float(prior["temperature"])-temp)>.001
    rows=ui.generate(prompt,"long")
    finish_cases(ui,prompt,temp,cap,initial,card,one,prior,rows)

def finish_cases(ui,prompt,temp,cap,initial,card,one,prior,rows):
    pre=[r for r in rows if r.get("state")=="generating" and r.get("status")=="generating" and r["text"].strip()]
    assert len({r["text"] for r in pre})>=2, rows
    initial_text=rows[-1]["text"]
    ui.snap("03-chat-response")
    parent=tid("thread-row")+f'[data-thread-id="{one}"]'
    ui.click("thread-menu",parent)
    ui.click("thread-rename")
    title="Offline notes "+vm.run
    ui.fill("thread-name",title)
    ui.click("thread-rename-confirm")
    wait(lambda:any(title in r["title"] for r in ui.rows()),"renamed conversation")
    two=ui.create()
    assert one!=two
    ui.settings(temp,4)
    short=ui.generate(prompt,"short")
    ui.snap("04-token-limit")
    ui.click("thread-menu",tid("thread-row")+f'[data-thread-id="{two}"]')
    ui.click("thread-delete")
    ui.click("thread-delete-confirm")
    wait(lambda:two not in {r["id"] for r in ui.rows()},"second conversation deletion")
    save("before-reboot",dict(prompt=prompt,temp=temp,cap=cap,initial=initial,card=card,one=one,prior=prior,two=two,title=title))
    vm.screen("act",ui.window,"close",check=False)
    wait(lambda:not ui.find_window(),"Jan window closes")
    finish_reopen(ui,prompt,temp,cap,initial,card,one,prior,two,title)

def finish_reopen(ui,prompt,temp,cap,initial,card,one,prior,two,title):
    rows=json.loads((vm.evidence/"long-frontend.json").read_text())
    pre=[r for r in rows if r.get("state")=="generating" and r.get("status")=="generating" and r["text"].strip()]
    initial_text=rows[-1]["text"]
    parent=tid("thread-row")+f'[data-thread-id="{one}"]'
    boot = vm.reboot()
    ui.open()
    after=ui.rows()
    assert two not in {r["id"] for r in after} and any(r["id"]==one and title in r["title"] for r in after),after
    ui.click("thread-open",parent)
    def messages():
        return ui.js("""[...document.querySelectorAll('[data-testid="chat-message"]')].map(e=>({role:e.dataset.role,body:e.querySelector('[data-testid="message-content"]')?.innerText||''}))""")
    restored=wait(lambda: msgs if len(msgs:=messages())>=2 else None,"persisted transcript")
    assert any(m["role"]=="user" and prompt in m["body"] for m in restored) and any(m["role"]=="assistant" and initial_text==m["body"] for m in restored),restored
    ui.snap("05-after-relaunch")
    events=inspect_engine()
    assert len({e["launchId"] for e in events if e["event"]=="app_started"})>=2
    assert any(e["event"]=="model_ready" for e in events)
    results={}
    for thread,requested,max_tokens in [(one,temp,cap),(two,temp,4)]:
        group=[e for e in events if e.get("threadId")==thread]
        completed=[e for e in group if e["event"]=="generation_finished" and e.get("status")=="completed"]
        assert len(completed)==1,completed
        end,=completed
        data=[e for e in group if e.get("generationId")==end["generationId"]]
        slot,=[e for e in data if e["event"]=="engine_slot_parameters"]
        assert abs(slot["params"]["temperature"]-requested)<.001,slot
        assert slot["params"]["max_tokens"]==max_tokens,slot
        used=end["usage"]["completion_tokens"]
        if thread==two or end["finishReason"]=="length":
            assert used==max_tokens and end["finishReason"]=="length",end
        else:
            assert end["finishReason"]=="stop" and 4<used<=max_tokens,end
        assert len([e for e in data if e["event"]=="engine_chunk" and e.get("contentCharacters",0)>0])>=2
        if thread==one:
            terminal=next(e for e in data if e["event"]=="engine_chunk" and e.get("finishReason"))
            cutoff=datetime.fromisoformat(terminal["at"].replace("Z","+00:00")).timestamp()*1000
            live=[r for r in pre if r["wallMs"] < cutoff]
            assert len({r["text"] for r in live})>=2, "Need two visible updates before the native finish frame"
        results[thread]=dict(slot=slot,end=end)
    vm.offline()
    report=dict(passed=["J1","J2","J3","J4"],archive=json.loads((vm.evidence/"package.json").read_text()),model=card,visibleUpdates=len({r["text"] for r in pre}),firstWindow=initial,secondWindow=ui.window,retainedId=one,deletedId=two,title=title,restored=restored,prompt=prompt,engine=results)
    report["reboot"] = boot
    report["rowsAfterReboot"] = after
    report["previousSettings"] = prior
    report["distinctUpdatesBeforeNativeFinish"] = len({r["text"] for r in live})
    save("acceptance",report)
    print(json.dumps(dict(passed=report["passed"],updates=report["visibleUpdates"],evidence=str(vm.evidence)),ensure_ascii=False))

def resume_after_long(prompt,temp,cap):
    # Preserve a completed native turn if a host-side wait elapsed before the webview settled.
    app=Jan()
    app.window=app.find_window()
    app.web=next(parts[0] for line in vm.screen("webs").splitlines()
                 if len(parts:=line.split())>=4 and parts[2]=="jan-offline" and parts[3]==app.window[1:])
    app.state("generation-status","completed")
    rows=app.js("globalThis.janObservations")
    save("long-frontend",rows)
    thread,=app.rows()
    log=(vm.evidence/"operations.log").read_text()
    def observed(name,prop):
        marker=f'document.querySelector({json.dumps(tid(name))})?.{prop} ?? null\n'
        return json.loads(log.split(marker,1)[1].splitlines()[0])
    prior={k:observed("setting-"+k,"value") for k in ("temperature","max-tokens")}
    finish_cases(app,prompt,temp,cap,app.window,observed("model-card","innerText"),thread["id"],prior,rows)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("run")
    p.add_argument("--prompt",default="List the numbers from one to one hundred in words, one number per line.")
    p.add_argument("--temperature",type=float,default=.35)
    p.add_argument("--cap",type=int,default=96)
    p.add_argument("--resume-after-long",action="store_true")
    args=p.parse_args()
    vm.configure(args.run)
    (resume_after_long if args.resume_after_long else execute)(args.prompt,args.temperature,args.cap)
