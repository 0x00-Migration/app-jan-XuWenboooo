#!/usr/bin/env python3
"""Read back completed live guest actions when the first checker rejected a valid early EOS."""

import argparse
from datetime import datetime
import json
from pathlib import Path
import re
import sys

from verify_evidence import demand, json_file, log_file, require_one, verify


def operation_records(operations):
    for record in re.split(r"(?m)(?=^\d+\.\d+ \$ )", operations):
        lines = record.strip().splitlines()
        if lines and lines[-1] == "exit=0":
            yield lines[0], lines[1:-2]


def final_snapshot(observations, marker):
    matches = [json.loads("\n".join(lines[1:])) for command, lines in observations
               if "$ acdev eval " in command and lines and marker in lines[0]]
    demand(matches, f"live observation missing in guest log: {marker}")
    return matches[-1]


def timestamp_ms(event):
    return datetime.fromisoformat(event["at"].replace("Z", "+00:00")).timestamp() * 1000


def collect(folder):
    inputs = json_file(folder, "before-reboot.json")
    package = json_file(folder, "package.json")
    operations = list(operation_records(log_file(folder, "operations.log")))
    boots = [(i, lines[0]) for i, (command, lines) in enumerate(operations)
             if "cat /proc/sys/kernel/random/boot_id" in command and len(lines) == 1
             and re.fullmatch(r"[0-9a-f-]{36}", lines[0])]
    (_, prev), (reboot_index, after_boot) = boots[-2:]
    after = operations[reboot_index + 1:]
    sidebar = final_snapshot(after, "title:e.querySelector")
    transcript = final_snapshot(after, "role:e.dataset.role,body:")
    window = next(command for command, _ in reversed(after)
                  if "$ acdev query " in command and "thread-open" in command)
    second_window = re.search(r"--window (w\d+)", window)[1]

    events = [json.loads(line) for line in log_file(folder, "backend.jsonl").splitlines()]
    results = {}
    for thread in (inputs["one"], inputs["two"]):
        end = require_one(events, "generation_finished", threadId=thread, status="completed")
        results[thread] = {"end": end, "slot": require_one(
            events, "engine_slot_parameters", threadId=thread, generationId=end["generationId"])}
    terminal = next(event for event in events if event["event"] == "engine_chunk"
                    and event.get("generationId") == results[inputs["one"]]["end"]["generationId"]
                    and event.get("finishReason"))
    frontend = json_file(folder, "long-frontend.json")
    increments = [r for r in frontend if r.get("state") == r.get("status") == "generating" and r["text"].strip()]
    return {
        "observation_source": "Live guest DOM and backend records from the completed test actions",
        "archive": package, "model": inputs["card"], "firstWindow": inputs["initial"], "secondWindow": second_window,
        "retainedId": inputs["one"], "deletedId": inputs["two"], "title": inputs["title"], "restored": transcript,
        "prompt": inputs["prompt"], "engine": results, "reboot": {"before": prev, "after": after_boot},
        "previousSettings": inputs["prior"], "rowsAfterReboot": sidebar,
        "visibleUpdates": len({r["text"] for r in increments}),
        "distinctUpdatesBeforeNativeFinish": len({r["text"] for r in increments if r["wallMs"] < timestamp_ms(terminal)}),
    }


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("review", type=Path)
    parser.add_argument("main", type=Path)
    args = parser.parse_args()
    acceptance = collect(args.review)
    main = json_file(args.main, "acceptance.json")
    independent = (
        acceptance["archive"]["sha256"] == main["archive"]["sha256"]
        and acceptance["archive"]["boot"] != main["archive"]["boot"]
        and acceptance["retainedId"] != main["retainedId"]
        and acceptance["prompt"] != main["prompt"]
    )
    write_json(args.review / "acceptance.json", acceptance)
    report = verify(args.review)
    report["independence"] = {
        "passed": independent, "archive_sha256": acceptance["archive"]["sha256"],
        "main_boot": main["archive"]["boot"], "review_install_boot": acceptance["archive"]["boot"],
        "independent_prompt": acceptance["prompt"],
    }
    acceptance["passed"] = [name for name in ("J1", "J2", "J3", "J4") if report[name]["passed"]]
    write_json(args.review / "acceptance.json", acceptance)
    write_json(args.review / "independent-verification.json", report)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if all(check["passed"] for check in report.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
