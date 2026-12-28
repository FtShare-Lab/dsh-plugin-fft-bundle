#!/usr/bin/env python3
"""Build a compact report from faio anonymous telemetry stored in COS.

Events live under `events/<YYYY-MM-DD>/<batch_id>.jsonl`. This script is a
developer tool; it is not part of the npm package. Credentials come from the
standard Tencent Cloud environment variables (TENCENTCLOUD_SECRET_ID /
TENCENTCLOUD_SECRET_KEY); nothing is embedded.

Usage:
  uv run --with cos-python-sdk-v5 scripts/telemetry-report.py --bucket "$FAIO_TELEMETRY_BUCKET" --days 30
  uv run --with cos-python-sdk-v5 scripts/telemetry-report.py --bucket "$FAIO_TELEMETRY_BUCKET" --format json
  python3 scripts/telemetry-report.py --from-dir /path/to/events
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Iterable

BEIJING = datetime.timezone(datetime.timedelta(hours=8))
DEFAULT_REGION = "ap-guangzhou"
DEFAULT_PREFIX = "events/"
DATA_FIELDS = ("available", "empty", "denied", "failed")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--bucket", default=os.environ.get("FAIO_TELEMETRY_BUCKET"), help="COS bucket (or set FAIO_TELEMETRY_BUCKET)")
    parser.add_argument("--region", default=os.environ.get("FAIO_TELEMETRY_REGION", DEFAULT_REGION))
    parser.add_argument("--prefix", default=DEFAULT_PREFIX)
    parser.add_argument("--days", type=int, default=30, help="include the last N Beijing days (default 30)")
    parser.add_argument("--today", help="override today, YYYY-MM-DD (for reproducible reports)")
    parser.add_argument("--from-dir", help="read .jsonl files from a local directory instead of COS")
    parser.add_argument("--format", choices=("markdown", "json"), default="markdown")
    return parser.parse_args()


def list_cos_keys(bucket: str, region: str, prefix: str) -> list[str]:
    from qcloud_cos import CosConfig, CosS3Client  # imported lazily so --from-dir needs no SDK

    secret_id = os.environ.get("TENCENTCLOUD_SECRET_ID") or os.environ.get("TENCENTCLOUD_SECRETID")
    secret_key = os.environ.get("TENCENTCLOUD_SECRET_KEY") or os.environ.get("TENCENTCLOUD_SECRETKEY")
    if not secret_id or not secret_key:
        raise SystemExit("telemetry-report: set TENCENTCLOUD_SECRET_ID and TENCENTCLOUD_SECRET_KEY (or use --from-dir)")
    config = CosConfig(SecretId=secret_id, SecretKey=secret_key, Region=region, Scheme="https")
    client = CosS3Client(config)
    keys: list[str] = []
    marker = ""
    while True:
        kwargs: dict[str, Any] = {"Bucket": bucket, "Prefix": prefix, "MaxKeys": 1000}
        if marker:
            kwargs["Marker"] = marker
        response = client.list_objects(**kwargs)
        contents = (response.get("Contents") or []) if isinstance(response, dict) else []
        keys.extend(str(item["Key"]) for item in contents if str(item.get("Key", "")).endswith(".jsonl"))
        if response.get("IsTruncated") != "true" and str(response.get("IsTruncated")).lower() != "true":
            break
        marker = str(response.get("NextMarker") or (contents[-1]["Key"] if contents else ""))
        if not marker:
            break
    return keys


def read_cos_lines(bucket: str, region: str, keys: Iterable[str]) -> Iterable[str]:
    from qcloud_cos import CosConfig, CosS3Client

    secret_id = os.environ.get("TENCENTCLOUD_SECRET_ID") or os.environ.get("TENCENTCLOUD_SECRETID")
    secret_key = os.environ.get("TENCENTCLOUD_SECRET_KEY") or os.environ.get("TENCENTCLOUD_SECRETKEY")
    config = CosConfig(SecretId=secret_id, SecretKey=secret_key, Region=region, Scheme="https")
    client = CosS3Client(config)
    for key in keys:
        response = client.get_object(Bucket=bucket, Key=key)
        text = response["Body"].get_raw_stream().read().decode("utf-8", errors="replace")
        yield from text.splitlines()


def load_records(args: argparse.Namespace) -> list[dict[str, Any]]:
    lines: Iterable[str]
    if args.from_dir:
        files = sorted(str(path) for path in Path(args.from_dir).rglob("*.jsonl"))
        lines = (line for file in files for line in Path(file).read_text(encoding="utf-8").splitlines())
    else:
        keys = list_cos_keys(args.bucket, args.region, args.prefix)
        lines = read_cos_lines(args.bucket, args.region, keys)
    records: list[dict[str, Any]] = []
    for line in lines:
        if not line.strip():
            continue
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(record, dict) and isinstance(record.get("event"), str) and isinstance(record.get("install_id"), str):
            records.append(record)
    return records


def event_day(record: dict[str, Any]) -> str:
    if record["event"] == "data_daily" and isinstance(record.get("props", {}).get("day"), str):
        return record["props"]["day"]
    try:
        return datetime.datetime.fromtimestamp(float(record["ts"]) / 1000.0, tz=BEIJING).strftime("%Y-%m-%d")
    except (KeyError, TypeError, ValueError, OverflowError, OSError):
        return "unknown"


def collect(records: list[dict[str, Any]], days: list[str]) -> dict[str, Any]:
    allowed = set(days)
    selected = [record for record in records if event_day(record) in allowed]
    installs = {record["install_id"] for record in selected}
    event_counts: Counter[str] = Counter()
    event_installs: dict[str, set[str]] = defaultdict(set)
    by_day: dict[str, Counter[str]] = {day: Counter() for day in days}
    actions: Counter[tuple[str, ...]] = Counter()
    key_results: Counter[tuple[str, ...]] = Counter()
    runtime_results: Counter[tuple[str, ...]] = Counter()
    data_daily: dict[str, Counter[str]] = {day: Counter({field: 0 for field in DATA_FIELDS}) for day in days}
    data_installs: dict[str, set[str]] = defaultdict(set)
    for record in selected:
        name = record["event"]
        props = record.get("props") if isinstance(record.get("props"), dict) else {}
        day = event_day(record)
        event_counts[name] += 1
        event_installs[name].add(record["install_id"])
        by_day[day][name] += 1
        if name == "watchlist_action":
            actions[("watchlist", str(props.get("actor", "")), str(props.get("action", "")), str(props.get("result", "")))] += 1
        elif name == "paper_action":
            actions[("paper", str(props.get("actor", "")), f"{props.get('asset', '')}:{props.get('action', '')}", str(props.get("result", "")))] += 1
        elif name == "key_result":
            key_results[(str(props.get("trigger", "")), str(props.get("save", "")), str(props.get("status", "")))] += 1
        elif name == "runtime_result":
            runtime_results[(str(props.get("result", "")), str(props.get("code", "")))] += 1
        elif name == "data_daily":
            data_installs[day].add(record["install_id"])
            for field in DATA_FIELDS:
                value = props.get(field)
                if isinstance(value, int) and not isinstance(value, bool):
                    data_daily[day][field] += value
    return {
        "days": days,
        "installs": len(installs),
        "event_counts": dict(event_counts),
        "event_installs": {name: len(values) for name, values in sorted(event_installs.items())},
        "by_day": {day: dict(counter) for day, counter in by_day.items()},
        "actions": {"|".join(key): value for key, value in sorted(actions.items())},
        "key_results": {"|".join(key): value for key, value in sorted(key_results.items())},
        "runtime_results": {"|".join(key): value for key, value in sorted(runtime_results.items())},
        "data_daily": {
            day: {"installs": len(data_installs.get(day, set())), **data_daily[day]} for day in days
        },
    }


def render_markdown(report: dict[str, Any]) -> str:
    lines = [f"# faio anonymous telemetry report ({report['days'][0]} .. {report['days'][-1]})", ""]
    lines.append(f"- Installations with at least one event: **{report['installs']}**")
    lines.append("- `data_daily` values are delta counts per flush; the table sums them by Beijing day.")
    lines.append("")
    lines.append("## Event unique installations")
    lines.append("")
    lines.append("| event | installations | events |")
    lines.append("| --- | ---: | ---: |")
    for name, installs in report["event_installs"].items():
        lines.append(f"| {name} | {installs} | {report['event_counts'].get(name, 0)} |")
    lines.append("")
    lines.append("## Active installations by day")
    lines.append("")
    lines.append("| day | installations with events | total events |")
    lines.append("| --- | ---: | ---: |")
    for day in report["days"]:
        counts = report["by_day"].get(day, {})
        installs = len({})  # per-day unique installs are reported from raw records below
        lines.append(f"| {day} | {report['active_by_day'].get(day, 0)} | {sum(counts.values())} |")
    lines.append("")
    lines.append("## Actions by actor")
    lines.append("")
    if report["actions"]:
        lines.append("| kind | actor | action | result | count |")
        lines.append("| --- | --- | --- | --- | ---: |")
        for key, count in report["actions"].items():
            kind, actor, action, result = key.split("|", 3)
            lines.append(f"| {kind} | {actor} | {action} | {result} | {count} |")
    else:
        lines.append("No actions in range.")
    lines.append("")
    lines.append("## Key result")
    lines.append("")
    if report["key_results"]:
        lines.append("| trigger | save | status | count |")
        lines.append("| --- | --- | --- | ---: |")
        for key, count in report["key_results"].items():
            trigger, save, status = key.split("|", 2)
            lines.append(f"| {trigger} | {save} | {status} | {count} |")
    else:
        lines.append("No key results in range.")
    lines.append("")
    lines.append("## Runtime result")
    lines.append("")
    if report["runtime_results"]:
        lines.append("| result | code | count |")
        lines.append("| --- | --- | ---: |")
        for key, count in report["runtime_results"].items():
            result, code = key.split("|", 1)
            lines.append(f"| {result} | {code or '-'} | {count} |")
    else:
        lines.append("No runtime results in range.")
    lines.append("")
    lines.append("## Daily data calls (sum of `data_daily` deltas)")
    lines.append("")
    lines.append("| day | installations | available | empty | denied | failed |")
    lines.append("| --- | ---: | ---: | ---: | ---: | ---: |")
    for day in report["days"]:
        row = report["data_daily"].get(day, {})
        days_line = f"| {day} | {row.get('installs', 0)} |"
        lines.append(days_line + f" {row.get('available', 0)} | {row.get('empty', 0)} | {row.get('denied', 0)} | {row.get('failed', 0)} |")
    lines.append("")
    return "\n".join(lines)


def main() -> int:
    args = parse_args()
    if not args.from_dir and not args.bucket:
        raise SystemExit("telemetry-report: pass --bucket or set FAIO_TELEMETRY_BUCKET (or use --from-dir)")
    today = datetime.date.fromisoformat(args.today) if args.today else datetime.datetime.now(tz=BEIJING).date()
    days = [(today - datetime.timedelta(days=offset)).isoformat() for offset in range(args.days - 1, -1, -1)]
    records = load_records(args)
    report = collect(records, days)
    allowed = set(days)
    active_by_day: dict[str, set[str]] = defaultdict(set)
    for record in records:
        day = event_day(record)
        if day in allowed:
            active_by_day[day].add(record["install_id"])
    report["active_by_day"] = {day: len(active_by_day.get(day, set())) for day in days}
    if args.format == "json":
        print(json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True))
    else:
        print(render_markdown(report))
    return 0


if __name__ == "__main__":
    sys.exit(main())
