"""Dispatch a synthetic Jan workflow through the real Dopame Dopa composer."""
import re
import time
import vm
from ui import Jan, wait, save

PROMPT = ('请用 Dopame 的桌面控件操作已安装的 Jan。打开 Jan，在 Model Hub 加载 Qwen2.5-0.5B-Instruct Q4_K_M。'
          '新建两个会话。保留一个，重命名为 Dopa Jan Acceptance，删除另一个。'
          '把 Temperature 改成 0.31，Max output tokens 改成 40 并保存。'
          '在保留会话输入 What is the capital of France? 并发送，观察逐步回复。'
          '关闭并从桌面应用列表重新打开 Jan，确认保留会话名称和消息、已删会话消失。'
          '只使用 Jan 的这些可见控件。报告具体业务结果。')

def check():
    def tree():
        return vm.screen("inspect","--window","w0","--offscreen")
    def element(role,name):
        m=re.search(rf'^\s+- {role} "{re.escape(name)}".*\[(w0\.\d+)\]',tree(),re.M)
        return m and m[1]
    report=dict(prompt=PROMPT,status="NOT_RUN",checks={})
    try:
        if 'region "Dopa 总管"' not in tree():
            vm.screen("act",wait(lambda:element("button","Dopa 总管"),"Dopa launcher"),"click")
        vm.screen("act",wait(lambda:element("textbox","跟总管说"),"Dopa composer"),"settext",PROMPT)
        vm.ac("vm","screenshot",vm.evidence/"dopa-composed.png")
        vm.screen("act",wait(lambda:element("button","发送"),"Dopa send"),"click")
        report["status"]="DISPATCHED"
        until=time.monotonic()+145
        while time.monotonic()<until:
            observed=tree()
            report["desktopTree"]=observed
            if any(word in observed for word in ("没能完成这次请求","请求失败","认证失败","API key")):
                report["status"]="DOPA_ERROR"
                break
            if "Dopa Jan Acceptance" in observed and "Paris" in observed:
                report["status"]="REQUIRES_BUSINESS_READBACK"
                break
            time.sleep(3)
        vm.ac("vm","screenshot",vm.evidence/"dopa-result.png")
        report["journal"]=vm.guest("journalctl","-b","--no-pager","-n","30","-g","boss|dopa.*error|dopame_backend",check=False)
    except Exception as error:
        report["error"]=str(error)
    finally:
        save("dopa-live",report)
    return report
