"""Stop a live Jan generation through its visible button, then send another prompt in that conversation."""
import argparse
import json
import vm
from ui import Jan, wait, tid, save, inspect_engine

def check():
    app=Jan()
    already=app.find_window()
    if already:
        vm.screen("act",already,"close",check=False)
        wait(lambda:not app.find_window(),"Jan closed")
    app.open()
    app.click("models-nav")
    if app.value("model-status","dataset.state")!="ready":
        app.click("model-load")
        app.state("model-status","ready")
    app.click("chat-nav")
    thread=app.create()
    app.settings(.2,512)
    app.fill("chat-input","Count from one to two hundred. Spell each number in English on its own line.")
    app.click("send-message")
    def partial():
        return app.js("""document.querySelector('[data-testid="chat-message"][data-role="assistant"][data-status="generating"] [data-testid="message-content"]')?.innerText || ''""")
    before=wait(partial,"visible partial reply before stop")
    app.click("stop-generation")
    app.state("generation-status","stopped")
    app.snap("06-stopped")
    app.settings(0,40)
    samples=app.generate("What is the capital of France? Give the city name.","after-stop")
    assert "paris" in samples[-1]["text"].lower(),samples[-1]
    app.snap("07-after-stop")
    events=inspect_engine("supplemental-")
    finished=[e for e in events if e.get("threadId")==thread and e["event"]=="generation_finished"]
    assert [e["status"] for e in finished]==["stopped","completed"],finished
    save("supplemental-stop",dict(thread=thread,partialBeforeStop=before,answer=samples[-1]["text"],generations=finished))
    print("Jan UI stop and send again passed")

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run_id")
    vm.configure(parser.parse_args().run_id)
    check()
