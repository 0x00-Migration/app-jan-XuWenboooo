#!/usr/bin/env python3
"""Recheck a Jan guest run from the recorded DOM samples and engine events."""

import argparse
from datetime import datetime
import json
import math
from pathlib import Path
import re
import sys


def demand(condition, message):
    if not condition:
        raise RuntimeError(message)


def json_file(folder, name):
    return json.loads((folder / name).read_text(encoding="utf-8"))


def log_file(folder, name):
    return (folder / name).read_text(encoding="utf-8")


def screenshot(folder, name):
    path = folder / f"{name}.png"
    with path.open("rb") as source:
        demand(source.read(8) == b"\x89PNG\r\n\x1a\n" and path.stat().st_size > 1000, f"missing screenshot {name}")
    return path.name


def require_one(events, name, **fields):
    matches = [e for e in events if e["event"] == name and all(e.get(k) == v for k, v in fields.items())]
    demand(len(matches) == 1, f"expected one {name} with {fields}, observed {len(matches)}")
    return matches[0]


def load_model(folder, events, acceptance, operations):
    package = json_file(folder, "package.json")
    demand(re.fullmatch(r"[0-9a-f]{64}", package["sha256"]) and package["uid"] != "0",
           "invalid installed package identity or root installation")
    demand(re.search(r"^backend/payload/bin/llama-server: (OK|成功)$", operations, re.M),
           "installed ELF checksum was absent")
    demand(re.search(r"^backend/payload/models/qwen2\.5-0\.5b-instruct-q4_k_m\.gguf: (OK|成功)$", operations, re.M),
           "installed GGUF checksum was absent")
    demand("Network is unreachable" in operations, "loopback-only guest evidence was absent")
    demand("qwen" in acceptance["model"].lower(), "model card did not show Qwen")
    started = require_one(events, "model_starting")
    ready = require_one(events, "model_ready", pid=started["pid"], modelId=started["modelId"])
    demand(ready["loadMs"] > 0 and started["modelBytes"] == 491400032, "model loading or model size was inconsistent")
    native = log_file(folder, "llama-server.log")
    demand("llama_model_loader" in native and "qwen2" in native.lower(), "native GGUF loader trace was absent")
    return {"model": started["modelId"], "pid": started["pid"], "load_ms": ready["loadMs"],
            "screenshots": [screenshot(folder, n) for n in ("01-model-discovery", "02-model-loaded")]}


def check_stream(folder, events, acceptance):
    rows = json_file(folder, "long-frontend.json")
    stage = [r for r in rows if r.get("state") == "generating" and r.get("status") == "generating" and r["text"].strip()]
    demand(len({r["text"] for r in stage}) >= 2, "DOM lacked two distinct in-progress assistant bodies")
    demand(rows[-1]["state"] == "completed" and rows[-1]["status"] == "completed", "assistant DOM did not finish")
    demand(stage[0]["monoMs"] < stage[-1]["monoMs"] <= rows[-1]["monoMs"], "in-progress DOM timestamps were inconsistent")
    demand(len(stage[-1]["text"]) > len(stage[0]["text"]), "assistant text failed to grow during streaming")
    end = require_one(events, "generation_finished", threadId=acceptance["retainedId"], status="completed")
    frames = [e for e in events if e["event"] == "engine_chunk" and e.get("generationId") == end["generationId"]]
    deltas = [e for e in frames if e["contentCharacters"] > 0]
    terminals = [event for event in frames if event.get("finishReason")]
    demand(len(terminals) == 1 and terminals[0]["finishReason"] == end["finishReason"], "native finish frame was missing or ambiguous")
    cutoff = datetime.fromisoformat(terminals[0]["at"].replace("Z", "+00:00")).timestamp() * 1000
    live = [row for row in stage if row["wallMs"] < cutoff]
    demand(len({row["text"] for row in live}) >= 2 and live[0]["wallMs"] < live[-1]["wallMs"],
           "the DOM lacked two separate visible updates before the native finish frame")
    demand(len(deltas) >= 2 and len({e["nativeCompletionId"] for e in frames}) == 1, "native engine chunks were inconsistent")
    demand([e["sequence"] for e in frames] == list(range(1, len(frames) + 1)), "missing or reordered native chunks")
    demand(end["visibleDeltas"] == len(deltas), "engine delta count disagreed with terminal event")
    demand(end["contentCharacters"] == sum(e["contentCharacters"] for e in deltas),
           "engine delta sizes disagreed with terminal content size")
    demand(end["firstDeltaMs"] > 0 and end["timings"]["predicted_per_second"] > 0, "native performance fields were absent")
    return {"frontend_nonempty_updates": len({r["text"] for r in stage}),
            "frontend_updates_before_native_finish": len({r["text"] for r in live}),
            "first_visible_update_ms": live[0]["wallMs"], "engine_finish_ms": cutoff, "native_content_chunks": len(deltas),
            "first_native_delta_ms": end["firstDeltaMs"], "native_tokens_per_second": end["timings"]["predicted_per_second"],
            "screenshot": screenshot(folder, "03-chat-response")}


def check_persistence(folder, events, acceptance):
    kept, deleted = acceptance["retainedId"], acceptance["deletedId"]
    demand(kept != deleted, "reused thread identity")
    a = require_one(events, "thread_created", threadId=kept)
    b = require_one(events, "thread_created", threadId=deleted)
    rename = require_one(events, "thread_updated", threadId=kept)
    delete = require_one(events, "thread_deleted", threadId=deleted)
    demand(a["monotonicMs"] <= rename["monotonicMs"] <= b["monotonicMs"] <= delete["monotonicMs"],
           "thread lifecycle chronology was inconsistent")
    launches = {e["launchId"] for e in events if e["event"] == "app_started"}
    boot = acceptance["reboot"]
    initial = acceptance["archive"]["boot"]
    expected_app_boot = initial
    if (folder / "prepared-resume.json").is_file():
        prepared = json_file(folder, "prepared-resume.json")
        demand(prepared["install_boot"] == initial and len({initial, boot["before"], boot["after"]}) == 3,
               "the staged run did not preserve separate install, initial launch and relaunch boot IDs")
        expected_app_boot = prepared["first_application_boot"]
    demand(len(launches) >= 2 and boot["before"] != boot["after"]
           and boot["before"] == expected_app_boot, "guest reboot and application relaunch were not evidenced")
    operations = log_file(folder, "operations.log")
    demand(boot["before"] in operations and boot["after"] in operations, "recorded boot IDs were absent from the raw log")
    after = {row["id"]: row["title"] for row in acceptance["rowsAfterReboot"]}
    demand(kept in after and acceptance["title"] in after[kept] and deleted not in after,
           "restored sidebar retained an incorrect or deleted conversation")
    restored = acceptance["restored"]
    final_text = json_file(folder, "long-frontend.json")[-1]["text"]
    demand(any(r["role"] == "user" and r["body"] == acceptance["prompt"] for r in restored),
           "original user prompt was absent from the reopened transcript")
    demand(any(r["role"] == "assistant" and r["body"] == final_text for r in restored),
           "reopened transcript disagreed with the prior final assistant DOM")
    return {"retained": kept, "deleted": deleted, "title": acceptance["title"], "distinct_launches": len(launches),
            "guest_boot_ids": boot,
            "screenshot": screenshot(folder, "05-after-relaunch")}


def check_sampler(folder, events, acceptance):
    comparisons = []
    dispatches = []
    for thread in (acceptance["retainedId"], acceptance["deletedId"]):
        end = require_one(events, "generation_finished", threadId=thread, status="completed")
        identity = {"threadId": thread, "generationId": end["generationId"], "launchId": end["launchId"]}
        requested = require_one(events, "generation_dispatch", **identity)["settings"]
        dispatches.append({key: value for key, value in requested.items() if key != "max_tokens"})
        local = require_one(events, "engine_slot_parameters", **identity)["params"]
        for name in ("temperature", "top_p", "top_k", "min_p", "repeat_penalty", "presence_penalty",
                     "frequency_penalty", "max_tokens"):
            demand(math.isclose(local[name], requested[name], abs_tol=1e-6), f"slot did not apply {name} for {thread}")
        default_seed = (1 << 32) - 1 if requested["seed"] == -1 else requested["seed"]
        demand(default_seed == local["seed"] and requested["stop"] == local["stop"], "slot did not apply seed or stopping controls")
        usage = end["usage"]
        tokens = usage["completion_tokens"]
        cap = local["max_tokens"]
        reason = end["finishReason"]
        demand((reason == "length" and tokens == cap) or (cap > 4 and reason == "stop" and 4 < tokens <= cap),
               "native finish reason and usage did not confirm the configured token limit")
        demand(usage["total_tokens"] == usage["prompt_tokens"] + usage["completion_tokens"], "token counts were inconsistent")
        comparisons.append({"thread": thread, "temperature": requested["temperature"], "tokens": tokens,
                            "requested_cap": cap, "finish_reason": reason})
    long, short = comparisons
    saved = [event["settings"] for event in events if event["event"] == "settings_saved"]
    default_temp = acceptance["previousSettings"]["temperature"]
    demand(long["temperature"] == short["temperature"] != float(default_temp) and long["tokens"] > short["tokens"] == 4,
           "the two UI settings did not isolate the configured token cap at the changed temperature")
    demand(dispatches[0] == dispatches[1], "a setting besides max_tokens changed between paired prompts")
    for config in comparisons:
        demand(any(s["temperature"] == config["temperature"] and s["max_tokens"] == config["requested_cap"] for s in saved),
               "the request settings were absent from the UI save log")
    return {"generations": comparisons, "screenshot": screenshot(folder, "04-token-limit")}


def verify(folder):
    acceptance = json_file(folder, "acceptance.json")
    events = [json.loads(line) for line in log_file(folder, "backend.jsonl").splitlines() if line.strip()]
    operations = log_file(folder, "operations.log")
    checks = {
        "J1": lambda: load_model(folder, events, acceptance, operations),
        "J2": lambda: check_stream(folder, events, acceptance),
        "J3": lambda: check_persistence(folder, events, acceptance),
        "J4": lambda: check_sampler(folder, events, acceptance),
    }
    output = {}
    for name, check in checks.items():
        try:
            output[name] = {"passed": True, **check()}
        except (KeyError, ValueError, TypeError, RuntimeError, OSError) as error:
            output[name] = {"passed": False, "reason": str(error)}
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evidence", type=Path)
    parser.add_argument("--other-run", type=Path, help="compare against a separate run with a different input and guest")
    args = parser.parse_args()
    output = verify(args.evidence)
    if args.other_run:
        first, second = [json_file(path, "acceptance.json") for path in (args.evidence, args.other_run)]
        identity = [r["archive"] for r in (first, second)]
        conditions = {
            "same_archive": identity[0]["sha256"] == identity[1]["sha256"],
            "different_guest_boot": identity[0]["boot"] != identity[1]["boot"],
            "different_prompt": first["prompt"] != second["prompt"],
            "different_thread": first["retainedId"] != second["retainedId"],
        }
        output["independence"] = {"passed": all(conditions.values()), **conditions}
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0 if all(item["passed"] for item in output.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
