"""Exercise each original feature using the installed Jan controls and raw inference records."""
import json
from ui import Jan, save, wait
import vm

def check(ui: Jan, thread_title: str):
    row=next(r for r in ui.rows() if r["title"]==thread_title)
    from ui import tid
    ui.click("thread-open", tid("thread-row")+f'[data-thread-id="{row["id"]}"]')
    wait(lambda:ui.exists("chat-input"),"open retained conversation")
    ui.generate("For this synthetic privacy test, note France and alex@example.test.","privacy-fixture")
    ui.click("workbench-nav")
    ui.click("verify-integrity")
    verified=wait(lambda:ui.value("integrity-result","innerText"),"model integrity result",timeout=150)
    assert "Checksum matches" in verified and "491400032" in verified
    ui.snap("workbench-integrity")

    ui.fill("budget-draft","Draft message.")
    ui.click("measure-budget")
    short=wait(lambda:ui.value("budget-result","innerText"),"short native token budget")
    ui.fill("budget-draft","Draft message followed by several additional words chosen for the budget check.")
    ui.click("measure-budget")
    long=wait(lambda: v if (v:=ui.value("budget-result","innerText")) and v!=short else None,"larger token budget")
    import re
    count=lambda text:int(re.search(r"Input (\d+)",text).group(1))
    assert count(long)>count(short),(short,long)
    ui.snap("workbench-budget")

    snapshot="""(async () => {
      const d = await Promise.all(['/api/settings','/api/threads'].map(path=>fetch(path).then(r=>r.json())));
      return d;
    })()"""
    before=ui.js(snapshot)
    ui.fill("compare-prompt","Write a single playful sentence about a robot discovering a garden.")
    ui.click("compare-sampling")
    samples=wait(lambda:ui.value("comparison-result","innerText"),"two original native samples",timeout=90)
    assert "Temperature 0" in samples and "Temperature 1.8" in samples
    assert ui.js(snapshot)==before,"comparison changed conversation or settings"
    ui.snap("workbench-temperature")

    ui.fill("private-text","France")
    ui.click("preview-redacted")
    preview=wait(lambda:ui.value("redacted-result","value"),"redacted copy")
    assert "France" not in preview and "alex@example.test" not in preview and "[redacted]" in preview,preview
    original=ui.js(f"fetch('/api/threads/{row['id']}').then(r=>r.json())")
    assert any("France" in message["content"] for message in original["messages"])
    ui.snap("workbench-redaction")
    result=dict(integrity=verified,budget={"short":short,"long":long},samples=samples,
                redacted=preview,sourceKept=True,settingsUnchanged=True)
    save("workbench-ui",result)
    return result
