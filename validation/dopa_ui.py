"""Dispatch a synthetic Jan workflow through the real Dopame Dopa composer."""
import re
import time
import vm
from ui import Jan, inspect_engine, wait, save

TITLE = 'Dopa Jan Acceptance'
QUESTION = 'What is the capital of France?'
PROMPT = ('请用 Dopame 的桌面控件操作已安装的 Jan。打开 Jan，在 Model Hub 加载 Qwen2.5-0.5B-Instruct Q4_K_M。'
          f'新建两个会话。保留一个，重命名为 {TITLE}，只删除另一个在本次任务新建的会话。'
          '把 Temperature 改成 0.31，Max output tokens 改成 40 并保存。'
          f'在保留会话输入 {QUESTION} 并发送，观察逐步回复。'
          '关闭并从桌面应用列表重新打开 Jan，确认保留会话名称和消息、已删会话消失。'
          '只使用 Jan 的这些可见控件。报告具体业务结果。')

def business_readback(before, after):
    events=after[before:]
    ui=Jan()
    retained=next((e['threadId'] for e in events if e['event']=='thread_updated'),None)
    if retained is None or not (window:=ui.find_window()):
        return {}
    ui.web=next(row.split()[0] for row in vm.screen('webs').splitlines()
                if len(row.split())>=4 and row.split()[2:4]==['jan-offline',window[1:]])
    rows=ui.rows()
    details=ui.js(f"fetch('/api/threads/{retained}').then(r=>r.json())")
    created={e['threadId'] for e in events if e['event']=='thread_created'}
    deleted={e['threadId'] for e in events if e['event']=='thread_deleted'} & created
    started=[e['launchId'] for e in events if e['event']=='app_started']
    turns=[e for e in events if e['event']=='generation_finished' and e.get('threadId')==retained]
    slots=[e['params'] for e in events if e['event']=='engine_slot_parameters' and e.get('threadId')==retained]
    messages=details.get('messages',[])
    answer=next((m for m in messages if m['role']=='assistant' and 'paris' in m['content'].lower()),None)
    ids={row['id'] for row in rows}
    return dict(
        J1=any(e['event']=='model_ready' and e.get('modelId')=='qwen-offline' for e in events),
        J2=bool(answer and any(e.get('status')=='completed' and e.get('visibleDeltas',0)>=2 for e in turns)),
        J3=bool(retained in created and any(row=={'id':retained,'title':TITLE} for row in rows)
                and deleted and not (deleted & ids) and len(set(started))>=2
                and any(m['role']=='user' and m['content']==QUESTION for m in messages) and answer),
        J4=any(abs(slot.get('temperature',0)-.31)<.001 and slot.get('max_tokens')==40 for slot in slots))

def check():
    def tree():
        return vm.screen("inspect","--window","w0","--offscreen")
    def element(role,name):
        m=re.search(rf'^\s+- {role} "{re.escape(name)}".*\[(w0\.\d+)\]',tree(),re.M)
        return m and m[1]
    report=dict(prompt=PROMPT,status="NOT_RUN",checks={})
    try:
        before=inspect_engine('dopa-before-')
        ui=Jan()
        if window:=ui.find_window():
            vm.screen('act',window,'close')
            wait(lambda:not ui.find_window(),'Jan closed before Dopa dispatch')
        if 'region "Dopa 总管"' not in tree():
            vm.screen("act",wait(lambda:element("button","Dopa 总管"),"Dopa launcher"),"click")
        vm.screen("act",wait(lambda:element("textbox","跟总管说") or element("textbox","交给总管一件事…"),
                             "Dopa composer"),"settext",PROMPT)
        vm.ac("vm","screenshot",vm.evidence/"dopa-composed.png")
        previous=tree()
        vm.screen("act",wait(lambda:element("button","发送"),"Dopa send"),"click")
        report["status"]="SUBMITTED"
        prompt_line='- text "'+PROMPT[:24]
        failure=re.compile(r'没能完成这次请求|出错了|请求失败|未配置|连接失败|认证失败|not configured|unauthorized',re.I)
        until=time.monotonic()+180
        while time.monotonic()<until:
            observed=tree()
            report["desktopTree"]=observed
            if observed.count(prompt_line)>previous.count(prompt_line):
                report["status"]="DISPATCHED"
            if len(failure.findall(observed))>len(failure.findall(previous)):
                report["status"]="DOPA_ERROR"
                break
            if 'Paris' in observed and TITLE in observed:
                report["checks"]=business_readback(len(before),inspect_engine('dopa-after-'))
                if report["checks"] and all(report["checks"].values()):
                    report["status"]="PASS"
                    break
            time.sleep(3)
        if not report['checks']:
            report['checks']=business_readback(len(before),inspect_engine('dopa-after-'))
        vm.ac("vm","screenshot",vm.evidence/"dopa-result.png")
        report["journal"]=vm.guest("journalctl","-b","--no-pager","-n","30","-g","boss|dopa.*error|dopame_backend",check=False)
    except Exception as error:
        report["error"]=str(error)
    finally:
        save("dopa-live",report)
    return report
