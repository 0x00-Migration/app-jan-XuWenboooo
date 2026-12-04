#!/usr/bin/env python3
"""Exercise the packaged llama-server directly, using only the Python standard library."""

import argparse
import hashlib
import http.client
import json
import math
import os
from pathlib import Path
import platform
import secrets
import socket
import subprocess
import sys
import time


ROOT = Path(__file__).resolve().parents[1]
ENGINE = "payload/bin/llama-server"
MODEL = "payload/models/qwen2.5-0.5b-instruct-q4_k_m.gguf"
ASSETS = {
    ENGINE: "b35868ee68a6713b84ff12680f890ad0d96ec5369ca1f34acda5443f68873563",
    MODEL: "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db",
}
ALIAS = "qwen-offline"
COMPLETIONS = "/v1/chat/completions"
CAPITAL = "What is the capital of France? Reply in one plain English sentence."
SAMPLING = "Write a single playful sentence about a robot discovering a garden."


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def milliseconds(start):
    return round((time.monotonic() - start) * 1000, 3)


def run(*argv):
    return subprocess.run(argv, capture_output=True, text=True, check=True, timeout=15).stdout


def network():
    return {
        "namespace": os.readlink("/proc/self/ns/net"),
        "interfaces": [item["ifname"] for item in json.loads(run("ip", "-j", "link", "show"))],
        "ipv4_routes": json.loads(run("ip", "-j", "-4", "route", "show", "table", "main")),
        "ipv6_routes": json.loads(run("ip", "-j", "-6", "route", "show", "table", "main")),
    }


def body(prompt, **settings):
    return {
        "model": ALIAS,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0,
        "max_tokens": 48,
        "seed": 777,
        "cache_prompt": False,
        **settings,
    }


class Client:
    def __init__(self, port, key):
        self.port = port
        self.headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}

    def request(self, method, path, payload=None, *, timeout=30, authenticated=True):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=timeout)
        headers = self.headers if authenticated else {}
        try:
            connection.request(method, path, None if payload is None else json.dumps(payload), headers)
            return connection, connection.getresponse()
        except BaseException:
            connection.close()
            raise

    def get_json(self, method, path, payload=None, *, timeout=30):
        connection, response = self.request(method, path, payload, timeout=timeout)
        try:
            data = json.load(response)
            require(response.status == 200, f"{path} returned {response.status}: {data}")
            return data
        finally:
            response.close()
            connection.close()

    def unauthorized(self):
        payload = body(CAPITAL)
        connection, response = self.request("POST", COMPLETIONS, payload, authenticated=False)
        try:
            return response.status
        finally:
            response.close()
            connection.close()

    def stream(self, request, trace_file, on_first_content=None):
        start = time.monotonic()
        connection, response = self.request("POST", COMPLETIONS, request)
        events = []
        text = []
        first_ms = last_ms = None
        done = False
        usage = None
        timings = None
        witness = None
        try:
            require(response.status == 200, f"stream HTTP status {response.status}")
            require(response.getheader("Content-Type", "").startswith("text/event-stream"),
                    "engine failed to send a text/event-stream response")
            with trace_file.open("w", encoding="utf-8") as trace:
                trace.write(json.dumps({"headers": dict(response.getheaders()), "request": request}) + "\n")
                while True:
                    line = response.readline()
                    if not line:
                        break
                    if not line.startswith(b"data:"):
                        continue
                    data = line[5:].strip().decode("utf-8")
                    arrival = milliseconds(start)
                    trace.write(json.dumps({"arrival_ms": arrival, "data": data}, ensure_ascii=False) + "\n")
                    if data == "[DONE]":
                        done = True
                        break
                    event = json.loads(data)
                    require("error" not in event, str(event))
                    events.append(event)
                    usage = event.get("usage") or usage
                    timings = event.get("timings") or timings
                    for choice in event.get("choices", []):
                        delta = choice["delta"].get("content")
                        if delta:
                            if first_ms is None:
                                first_ms = arrival
                            last_ms = arrival
                            text.append(delta)
                    if text and on_first_content:
                        witness = on_first_content()
                        break
        finally:
            response.close()
            connection.close()
        return {
            "response": "".join(text),
            "content_events": len(text),
            "json_events": len(events),
            "done": done,
            "first_content_ms": first_ms,
            "last_content_ms": last_ms,
            "wall_ms": milliseconds(start),
            "usage": usage,
            "engine_timings": timings,
            "witness_while_open": witness,
        }


def ready(client, process, start):
    while time.monotonic() - start < 60:
        require(process.poll() is None, f"llama-server stopped during startup ({process.returncode})")
        try:
            if client.get_json("GET", "/health", timeout=0.5).get("status") == "ok":
                return milliseconds(start)
        except (RuntimeError, OSError, http.client.HTTPException):
            time.sleep(0.1)
    raise RuntimeError("llama-server failed to become ready within the startup polling window")


def wait_idle(client):
    start = time.monotonic()
    for _ in range(100):
        slots = client.get_json("GET", "/slots")
        if slots and all(not slot["is_processing"] for slot in slots):
            return milliseconds(start), slots
        time.sleep(0.05)
    raise RuntimeError("engine slot stayed busy after disconnect")


def status(pid):
    fields = ("VmHWM", "VmRSS", "Threads")
    lines = Path(f"/proc/{pid}/status").read_text().splitlines()
    return dict(line.split(":\t", 1) for line in lines if line.split(":", 1)[0] in fields)


def verify_assets(root):
    evidence = {}
    for name, expected in ASSETS.items():
        path = root / name
        digest = hashlib.sha256()
        with path.open("rb") as source:
            while block := source.read(1024 * 1024):
                digest.update(block)
        require(digest.hexdigest() == expected, f"SHA-256 mismatch for {name}")
        evidence[name] = {"sha256": expected, "bytes": path.stat().st_size}
    return evidence


def advise_cold_reads(root):
    result = {"host_cache_controlled": False, "files": {}}
    for name in ASSETS:
        if not hasattr(os, "posix_fadvise") or not hasattr(os, "POSIX_FADV_DONTNEED"):
            result["files"][name] = "POSIX_FADV_DONTNEED unavailable"
            continue
        try:
            with (root / name).open("rb") as source:
                os.posix_fadvise(source.fileno(), 0, 0, os.POSIX_FADV_DONTNEED)
            result["files"][name] = "POSIX_FADV_DONTNEED accepted (advisory)"
        except OSError as error:
            result["files"][name] = f"POSIX_FADV_DONTNEED failed: {error.strerror}"
    return result


def test_requests(client, output, result):
    result["models"] = client.get_json("GET", "/v1/models")
    require(any(model["id"] == ALIAS for model in result["models"]["data"]),
            "bundled model alias was absent from /v1/models")
    result["completion_without_key_status"] = client.unauthorized()
    require(result["completion_without_key_status"] == 401, "completions without an API key were accepted")

    stream_settings = {"stream": True, "stream_options": {"include_usage": True}}
    result["slots_before_requests"] = client.get_json("GET", "/slots")
    stream = client.stream(body(CAPITAL, **stream_settings), output / "initial-stream.jsonl")
    result["first_stream"] = stream
    require(stream["content_events"] >= 3 and stream["done"] and "Paris" in stream["response"],
            "first stream did not produce a complete, incremental answer")
    require(stream["last_content_ms"] > stream["first_content_ms"], "content did not arrive at distinct times")
    require(stream["usage"]["completion_tokens"] > 0 and stream["engine_timings"]["predicted_per_second"] > 0,
            "completed stream did not report token usage and throughput")

    long = body("Write one line for every number from 1 to 250. Begin now.", **stream_settings,
                max_tokens=480, ignore_eos=True, temperature=0.65, top_p=0.91, top_k=31, min_p=0.04)
    cancelled = client.stream(long, output / "cancelled-stream.jsonl",
                              on_first_content=lambda: client.get_json("GET", "/slots"))
    result["cancelled_stream"] = cancelled
    require(cancelled["content_events"] >= 1 and not cancelled["done"], "no active stream to cancel")
    active = next((slot for slot in cancelled["witness_while_open"] if slot["is_processing"]), None)
    require(active is not None, "no processing slot witnessed before disconnect")
    for name in ("top_k", "max_tokens", "seed", "ignore_eos", "stream"):
        require(active["params"][name] == long[name], f"engine did not apply {name}")
    for name in ("temperature", "top_p", "min_p"):
        require(math.isclose(active["params"][name], long[name], abs_tol=1e-6), f"engine did not apply {name}")
    idle_ms, slots = wait_idle(client)
    result["disconnect_to_idle_ms"] = idle_ms
    result["slots_after_cancel"] = slots
    released = next((slot for slot in slots if slot["id_task"] == active["id_task"]), None)
    require(released is not None and released["next_token"]["n_remain"] > 0,
            "cancelled task did not release its slot before reaching the token limit")

    rerun = client.stream(body(CAPITAL, **stream_settings), output / "regenerated-stream.jsonl")
    result["regenerated_stream"] = rerun
    result["slots_after_regeneration"] = client.get_json("GET", "/slots")
    require(rerun["done"] and rerun["response"] == stream["response"],
            "identical re-generation failed after cancellation")

    samples = []
    result["sampling"] = samples
    for temp, cap in ((0, 32), (0, 32), (1.8, 32), (0, 4)):
        request = body(SAMPLING, temperature=temp, max_tokens=cap, top_k=0, top_p=1, min_p=0)
        response = client.get_json("POST", COMPLETIONS, request)
        samples.append({"request": request, "response": response, "slot": client.get_json("GET", "/slots")[0]})
    answers = [sample["response"]["choices"][0]["message"]["content"] for sample in samples]
    require(answers[0] and answers[0] == answers[1] and answers[0] != answers[2],
            "fixed seed/temperature controls did not produce the expected repeat and difference")
    limited = samples[3]["response"]
    require(limited["choices"][0]["finish_reason"] == "length" and limited["usage"]["completion_tokens"] == 4,
            "engine did not enforce the requested four-token output cap")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT, help="root of source or installed package")
    parser.add_argument("--output", type=Path, required=True, help="new directory for evidence")
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--require-offline", action="store_true", help="fail unless only loopback exists")
    args = parser.parse_args()
    if args.threads < 1:
        parser.error("--threads must be positive")
    root = args.root.resolve()
    args.output.mkdir(parents=True, exist_ok=False)
    result = {"passed": False, "scope": "Direct engine probe", "system": platform.platform()}
    process = None
    try:
        result["network"] = network()
        net = result["network"]
        result["loopback_only"] = net["interfaces"] == ["lo"] and not net["ipv4_routes"] and not net["ipv6_routes"]
        require(not args.require_offline or result["loopback_only"], "only loopback may be present for offline evidence")
        result["assets"] = verify_assets(root)
        engine = str(root / ENGINE)
        result["engine_version"] = subprocess.run([engine, "--version"], capture_output=True, text=True,
                                                 check=True, timeout=15).stderr.strip()
        result["ldd"] = run("ldd", engine)
        with socket.socket() as candidate:
            candidate.bind(("127.0.0.1", 0))
            port = candidate.getsockname()[1]
        key = secrets.token_urlsafe(24)
        command = [engine, "--model", str(root / MODEL), "--alias", ALIAS, "--host", "127.0.0.1",
                   "--port", str(port), "--ctx-size", "768", "--parallel", "1",
                   "--threads", str(args.threads), "--n-gpu-layers", "0", "--no-webui", "--slots"]
        result["command"] = command + ["--api-key", "<ephemeral>"]
        client = Client(port, key)
        with (args.output / "engine.log").open("wb") as log:
            result["cache_before_launch"] = advise_cold_reads(root)
            start = time.monotonic()
            process = subprocess.Popen(command + ["--api-key", key], stdout=log, stderr=log)
            result["spawn_to_health_ms"] = ready(client, process, start)
            test_requests(client, args.output, result)
            result["memory_after_requests"] = status(process.pid)
        process.terminate()
        result["exit_code"] = process.wait(timeout=10)
        require(result["exit_code"] == 0, "engine failed to shut down after SIGTERM")
        result["passed"] = True
    except Exception as error:
        result["error"] = f"{type(error).__name__}: {error}"
    finally:
        if process and process.poll() is None:
            process.kill()
            process.wait(timeout=10)
        (args.output / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n",
                                                 encoding="utf-8")
    print(json.dumps({"passed": result["passed"], "evidence": str(args.output), "error": result.get("error")},
                     ensure_ascii=False))
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
