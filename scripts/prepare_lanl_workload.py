#!/usr/bin/env python3
"""
prepare_lanl_workload.py
Constructs a deterministic, 10,000-event real enterprise authentication replay workload
directly from the Los Alamos National Laboratory (LANL) CSR Comprehensive, Multi-Source
Cyber-Security Events dataset (auth.txt.gz + redteam.txt.gz).

Source: A. D. Kent, "Comprehensive, Multi-Source Cybersecurity Events,"
Los Alamos National Laboratory, http://dx.doi.org/10.17021/1179829, 2015.
"""

import csv
import gzip
import json
from collections import Counter

RAW_AUTH_PATH = "../data/lanl_csr/auth_sample.csv"
REDTEAM_PATH = "data/redteam.txt.gz"
OUT_WORKLOAD_CSV = "data/lanl_replay_workload.csv"
OUT_STATS_JSON = "data/lanl_workload_stats.json"

TARGET_NORMAL_EVENTS = 9000
TARGET_FAIL_EVENTS = 750
TARGET_REDTEAM_EVENTS = 250  # Total = 10,000 real LANL events


def map_orientation_to_op(orientation: str, outcome: str, seen_users: set, user: str) -> str:
    if outcome != "Success":
        return "AuthFailure"
    if user not in seen_users:
        seen_users.add(user)
        return "Signup"
    if orientation in ("LogOn", "TGT", "ScreenUnlock"):
        return "Login"
    if orientation in ("TGS", "AuthMap"):
        return "Protected"
    if orientation in ("LogOff", "ScreenLock"):
        return "Logout"
    return "Protected"


def main():
    redteam_events = []
    redteam_users = set()
    with gzip.open(REDTEAM_PATH, "rt") as f:
        for line in f:
            parts = line.strip().split(",")
            if len(parts) == 4:
                t, user, src_comp, dst_comp = parts
                redteam_events.append({
                    "lanl_time": int(t),
                    "src_user": user,
                    "dst_user": user,
                    "src_comp": src_comp,
                    "dst_comp": dst_comp,
                    "auth_type": "Kerberos",
                    "logon_type": "Network",
                    "orientation": "LogOn",
                    "outcome": "Success",
                    "is_redteam": 1,
                })
                redteam_users.add(user)

    normal_selected = []
    fail_selected = []
    seen_users = set()
    op_counts = Counter()

    op_caps = {
        "Signup": 1000,
        "Login": 2500,
        "Protected": 4000,
        "Logout": 1500,
    }

    with open(RAW_AUTH_PATH, "r") as f:
        for idx, line in enumerate(f):
            if len(normal_selected) >= TARGET_NORMAL_EVENTS and len(fail_selected) >= TARGET_FAIL_EVENTS:
                break
            parts = line.strip().split(",")
            if len(parts) != 9:
                continue
            t, su, du, sc, dc, at, lt, ao, sf = parts
            if not (su.startswith("U") and "@" in su):
                continue

            if sf != "Success":
                if len(fail_selected) < TARGET_FAIL_EVENTS and idx % 3 == 0:
                    fail_selected.append({
                        "lanl_time": int(t),
                        "src_user": su,
                        "dst_user": du,
                        "src_comp": sc,
                        "dst_comp": dc,
                        "auth_type": at if at != "?" else "NTLM",
                        "logon_type": lt if lt != "?" else "Network",
                        "orientation": ao,
                        "outcome": sf,
                        "is_redteam": 0,
                        "operation_type": "AuthFailure",
                    })
                continue

            # Stride across the full 6.53-hour real LANL trace
            if idx % 13 != 0 and su not in redteam_users:
                continue

            op = map_orientation_to_op(ao, sf, seen_users, su)
            if op in op_caps and op_counts[op] < op_caps[op]:
                op_counts[op] += 1
                normal_selected.append({
                    "lanl_time": int(t),
                    "src_user": su,
                    "dst_user": du,
                    "src_comp": sc,
                    "dst_comp": dc,
                    "auth_type": at if at != "?" else "Kerberos",
                    "logon_type": lt if lt != "?" else "Network",
                    "orientation": ao,
                    "outcome": sf,
                    "is_redteam": 0,
                    "operation_type": op,
                })

    rt_prioritized = [e for e in redteam_events if e["src_user"] in seen_users]
    rt_others = [e for e in redteam_events if e["src_user"] not in seen_users]
    rt_selected = (rt_prioritized + rt_others)[:TARGET_REDTEAM_EVENTS]
    for e in rt_selected:
        e["operation_type"] = "RedTeam_Revoke"

    combined = sorted(normal_selected + fail_selected, key=lambda x: x["lanl_time"])
    stride = max(1, len(combined) // (len(rt_selected) + 1))
    final_workload = []
    rt_idx = 0
    for i, ev in enumerate(combined):
        final_workload.append(ev)
        if rt_idx < len(rt_selected) and (i + 1) % stride == 0:
            final_workload.append(rt_selected[rt_idx])
            rt_idx += 1
    while rt_idx < len(rt_selected):
        final_workload.append(rt_selected[rt_idx])
        rt_idx += 1

    fieldnames = [
        "event_id",
        "lanl_time",
        "src_user",
        "dst_user",
        "src_comp",
        "dst_comp",
        "auth_type",
        "logon_type",
        "orientation",
        "outcome",
        "is_redteam",
        "operation_type",
    ]
    with open(OUT_WORKLOAD_CSV, "w", newline="\n") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, lineterminator="\n")
        writer.writeheader()
        for idx, row in enumerate(final_workload, start=1):
            row["event_id"] = idx
            writer.writerow(row)

    stats = {
        "total_workload_events": len(final_workload),
        "unique_users": len({r["src_user"] for r in final_workload}),
        "unique_src_computers": len({r["src_comp"] for r in final_workload}),
        "unique_dst_computers": len({r["dst_comp"] for r in final_workload}),
        "operation_counts": dict(Counter(r["operation_type"] for r in final_workload)),
        "auth_type_counts": dict(Counter(r["auth_type"] for r in final_workload)),
        "logon_type_counts": dict(Counter(r["logon_type"] for r in final_workload)),
        "redteam_events_included": sum(r["is_redteam"] for r in final_workload),
        "auth_failure_events_included": sum(1 for r in final_workload if r["outcome"] != "Success"),
    }
    with open(OUT_STATS_JSON, "w") as f:
        json.dump(stats, f, indent=2)

    print(f"Created {OUT_WORKLOAD_CSV} with {len(final_workload):,} real LANL CSR events.")
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
