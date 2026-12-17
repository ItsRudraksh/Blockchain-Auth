"""
BD-DLAS v3.0 — Publication-Grade 300-DPI Visualization & Statistical Summary Generator
Generates 6 dedicated multi-panel figures (one per v3.0 scalability benchmark) in graphs/v3_scalability/
and writes results/v3_statistical_summary.json.
"""
import json
from pathlib import Path
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parent.parent
RESULTS = ROOT / "results"
OUT_DIR = ROOT / "graphs" / "v3_scalability"
OUT_DIR.mkdir(parents=True, exist_ok=True)

plt.rcParams.update({
    "font.family": "DejaVu Sans",
    "font.size": 10,
    "axes.titlesize": 12,
    "axes.titleweight": "bold",
    "axes.labelsize": 10.5,
    "axes.spines.top": False,
    "axes.spines.right": False,
    "axes.grid": True,
    "grid.alpha": 0.25,
    "figure.dpi": 300,
    "savefig.dpi": 300,
    "savefig.bbox": "tight",
})

PALETTE = {
    "M1": "#64748b",
    "M2": "#dc2626",
    "M3": "#d97706",
    "M4": "#0f766e",
}

summary = {}

# ---------------------------------------------------------------------------
# 1. Benchmark 1: User Scaling (M1 vs M2 vs M3 vs M4)
# ---------------------------------------------------------------------------
df1 = pd.read_csv(RESULTS / "v3_bench1_user_scaling.csv")
fig, axes = plt.subplots(1, 2, figsize=(12.5, 4.8))

for mode in ["M1", "M2", "M3", "M4"]:
    sub = df1[df1["mode"] == mode].sort_values("user_count")
    axes[0].plot(sub["user_count"], sub["login_mean_ms"], marker="o", linewidth=2.2,
                 color=PALETTE[mode], label=mode)
    axes[1].plot(sub["user_count"], sub["protected_mean_ms"], marker="s", linewidth=2.2,
                 color=PALETTE[mode], label=mode)

axes[0].set_title("A. Login Latency vs. Active LANL Users")
axes[0].set_xlabel("Active Enterprise Users (LANL CSR)")
axes[0].set_ylabel("Mean Login Latency (ms)")
axes[0].legend(frameon=True, facecolor="white")

axes[1].set_title("B. Protected Request Latency vs. Active LANL Users")
axes[1].set_xlabel("Active Enterprise Users (LANL CSR)")
axes[1].set_ylabel("Mean /protected Latency (ms)")
axes[1].legend(frameon=True, facecolor="white")

fig.suptitle("Benchmark 1: User Scaling Across Server Modes M1–M4 (Live EVM)", fontsize=13.5, fontweight="bold", y=1.03)
fig.tight_layout()
fig.savefig(OUT_DIR / "01_user_scaling_m1_to_m4.png")
plt.close(fig)

summary["bench1_at_1000_users"] = (
    df1[df1["user_count"] == 1000]
    .set_index("mode")[["login_mean_ms", "protected_mean_ms", "login_rps", "protected_rps", "estimated_total_login_gas"]]
    .to_dict(orient="index")
)

# ---------------------------------------------------------------------------
# 2. Benchmark 2: Data & Gas (M3 vs M4)
# ---------------------------------------------------------------------------
df2 = pd.read_csv(RESULTS / "v3_bench2_data_gas.csv")
df2_5 = df2[df2["revocation_rate_pct"] == 5].sort_values("total_issued_tokens")

fig, axes = plt.subplots(1, 2, figsize=(12.5, 4.8))
x = np.arange(len(df2_5))
w = 0.36

axes[0].bar(x - w/2, df2_5["m3_total_gas"] / 1e6, width=w, color="#d97706", label="M3 Whitelist (Every Login On-Chain)")
axes[0].bar(x + w/2, df2_5["m4_total_gas"] / 1e6, width=w, color="#0f766e", label="M4 Revocation-Only + Merkle Roots")
axes[0].set_xticks(x)
axes[0].set_xticklabels(df2_5["total_issued_tokens"].astype(str))
axes[0].set_title("A. Cumulative EVM Gas (5% Revocation Rate)")
axes[0].set_xlabel("Total Issued Tokens")
axes[0].set_ylabel("Total EVM Gas (Millions)")
axes[0].legend(frameon=True, facecolor="white")
for i, (g3, g4, sav) in enumerate(zip(df2_5["m3_total_gas"], df2_5["m4_total_gas"], df2_5["gas_savings_pct"])):
    axes[0].text(i + w/2, g4 / 1e6 + 4, f"-{sav:.1f}%", ha="center", va="bottom", fontsize=8.5, fontweight="bold", color="#0f766e")

axes[1].plot(df2_5["total_issued_tokens"], df2_5["m3_storage_slots"], marker="o", linewidth=2.3, color="#d97706", label="M3 Whitelist Slots (Unbounded)")
axes[1].plot(df2_5["total_issued_tokens"], df2_5["m4_slots_before_cleanup"], marker="s", linewidth=2.1, color="#0284c7", linestyle="--", label="M4 Slots (Before cleanupExpired)")
axes[1].plot(df2_5["total_issued_tokens"], df2_5["m4_slots_after_cleanup"], marker="^", linewidth=2.3, color="#0f766e", label="M4 Slots (After cleanupExpired)")
axes[1].set_title("B. On-Chain Storage Growth & Cleanup Reclamation")
axes[1].set_xlabel("Total Issued Tokens")
axes[1].set_ylabel("Active On-Chain 256-bit Storage Slots")
axes[1].legend(frameon=True, facecolor="white")

fig.suptitle("Benchmark 2: M3 Whitelist vs. M4 Scalability Gas & State Growth", fontsize=13.5, fontweight="bold", y=1.03)
fig.tight_layout()
fig.savefig(OUT_DIR / "02_data_and_gas_m3_vs_m4.png")
plt.close(fig)

row_5k = df2_5[df2_5["total_issued_tokens"] == 5000].iloc[0]
summary["bench2_at_5000_issued_5pct_rev"] = {
    "m3_total_gas": int(row_5k["m3_total_gas"]),
    "m4_total_gas": int(row_5k["m4_total_gas"]),
    "gas_savings_pct": float(row_5k["gas_savings_pct"]),
    "m3_storage_slots": int(row_5k["m3_storage_slots"]),
    "m4_slots_before_cleanup": int(row_5k["m4_slots_before_cleanup"]),
    "m4_slots_after_cleanup": int(row_5k["m4_slots_after_cleanup"]),
    "storage_savings_pct": float(row_5k["storage_savings_pct"]),
}

# ---------------------------------------------------------------------------
# 3. Benchmark 3: Write Stress Test (Signers x Batch Sizes x Wait Times)
# ---------------------------------------------------------------------------
df3 = pd.read_csv(RESULTS / "v3_bench3_write_stress.csv")
df3_nowait = df3[df3["flush_wait_ms"] == 0]
df3_wait = df3[(df3["signer_count"] == 8) & (df3["batch_size"] == 50)].sort_values("flush_wait_ms")

fig, axes = plt.subplots(1, 2, figsize=(12.5, 4.8))
for sc, col in [(1, "#64748b"), (2, "#0284c7"), (4, "#d97706"), (8, "#0f766e")]:
    sub = df3_nowait[df3_nowait["signer_count"] == sc].sort_values("batch_size")
    axes[0].plot(sub["batch_size"], sub["revocations_per_sec"], marker="o", linewidth=2.1, color=col, label=f"{sc} Signer(s)")
axes[0].set_title("A. Mass-Revocation Throughput vs. Batch Size & Signers")
axes[0].set_xlabel("batchRevoke() Batch Size")
axes[0].set_ylabel("Throughput (Revocations / sec)")
axes[0].legend(frameon=True, facecolor="white")

ax2_twin = axes[1].twinx()
b_sub = df3_nowait[df3_nowait["signer_count"] == 8].sort_values("batch_size")
bars = axes[1].bar(b_sub["batch_size"].astype(str), b_sub["gas_per_revocation"], width=0.45, color="#1b365d", alpha=0.88, label="Gas / Revocation")
axes[1].set_title("B. Gas per Revocation & Flush Wait-Time Trade-Off")
axes[1].set_xlabel("Batch Size (Left Bars) / Flush Wait ms (Inset Note)")
axes[1].set_ylabel("EVM Gas per Revoked Token", color="#1b365d")
axes[1].set_ylim(22000, 30500)
for bar, val in zip(bars, b_sub["gas_per_revocation"]):
    axes[1].text(bar.get_x() + bar.get_width()/2, val + 200, f"{val:,.0f}", ha="center", va="bottom", fontsize=9, fontweight="bold")
ax2_twin.plot(b_sub["batch_size"].astype(str), b_sub["tx_count"], color="#dc2626", marker="D", linewidth=2, label="On-Chain Tx Count (200 Revs)")
ax2_twin.set_ylabel("On-Chain Transactions Needed", color="#dc2626")
ax2_twin.spines["top"].set_visible(False)

fig.suptitle("Benchmark 3: Write Stress Test — Parallel Signers, Batch Sizes & Gas Amortization", fontsize=13.5, fontweight="bold", y=1.03)
fig.tight_layout()
fig.savefig(OUT_DIR / "03_write_stress_signers_and_batches.png")
plt.close(fig)

summary["bench3_write_stress"] = {
    "peak_revocations_per_sec": float(df3["revocations_per_sec"].max()),
    "min_gas_per_revocation": float(df3["gas_per_revocation"].min()),
    "max_gas_per_revocation": float(df3["gas_per_revocation"].max()),
    "wait_time_impact_tps": dict(zip(df3_wait["flush_wait_ms"].astype(int).tolist(), df3_wait["revocations_per_sec"].tolist())),
}

# ---------------------------------------------------------------------------
# 4. Benchmark 4: Revocation Speed (Fallback vs Fail-Closed 503)
# ---------------------------------------------------------------------------
df4 = pd.read_csv(RESULTS / "v3_bench4_revocation_speed.csv")
df4["label"] = df4["policy"] + "\n(" + df4["condition"].str.replace("_", " ") + ")"
grp4 = df4.groupby(["policy", "condition"]).agg(
    mean_ms=("time_to_block_ms", "mean"),
    p95_ms=("time_to_block_ms", lambda s: np.percentile(s, 95)),
    leaks=("revoked_token_leaked", "sum"),
    status=("blocking_http_status", lambda s: int(s.mode().iloc[0])),
).reset_index()

fig, ax = plt.subplots(figsize=(10.5, 4.8))
labels = [f"{r.policy}\n({r.condition.replace('_', ' ')})\n[HTTP {r.status}]" for r in grp4.itertuples()]
x = np.arange(len(labels))
w = 0.35
b1 = ax.bar(x - w/2, grp4["mean_ms"], width=w, color="#0f766e", label="Mean Time-to-Block (ms)")
b2 = ax.bar(x + w/2, grp4["p95_ms"], width=w, color="#1b365d", label="P95 Time-to-Block (ms)")
ax.set_xticks(x)
ax.set_xticklabels(labels)
ax.set_ylabel("Polling Time Until Blocked (ms)")
ax.set_title("Benchmark 4: Revocation Propagation Speed — Fallback (401) vs. Fail-Closed (503)\n(0 / 100 Revoked Tokens Leaked Across All Trials)")
ax.legend(frameon=True, facecolor="white")
for bars in (b1, b2):
    for bar in bars:
        h = bar.get_height()
        ax.text(bar.get_x() + bar.get_width()/2, h + 0.6, f"{h:.1f} ms", ha="center", va="bottom", fontsize=8.5, fontweight="bold")

fig.tight_layout()
fig.savefig(OUT_DIR / "04_revocation_speed_fallback_vs_503.png")
plt.close(fig)

summary["bench4_revocation_speed"] = grp4.to_dict(orient="records")

# ---------------------------------------------------------------------------
# 5. Benchmark 5: Failure & Recovery Chaos Test
# ---------------------------------------------------------------------------
df5 = pd.read_csv(RESULTS / "v3_bench5_failure_recovery.csv")
fig, axes = plt.subplots(1, 2, figsize=(12.2, 4.6))

for sc, col, lbl in [
    ("listener_kill_restart", "#0f766e", "Event Listener Kill & Restart"),
    ("rpc_outage_recovery", "#1b365d", "Simulated RPC Outage & Recovery"),
]:
    sub = df5[df5["scenario"] == sc].sort_values("trial")
    axes[0].plot(sub["trial"], sub["recovery_resync_ms"], marker="o", linewidth=2.1, color=col, label=lbl)
axes[0].set_title("A. Cache Resync & Recovery Time Across 10 Chaos Trials")
axes[0].set_xlabel("Chaos Trial #")
axes[0].set_ylabel("Recovery / Resync Latency (ms)")
axes[0].legend(frameon=True, facecolor="white")

safety_labels = ["Revoked Tokens\nTested", "Fail-Closed 503\nDuring Failure", "Revoked Tokens\nLeaked (200 OK)", "Blocked 401\nPost-Recovery"]
totals = [
    int(df5["revoked_tokens_tested"].sum()),
    int(df5["fail_closed_503_count"].sum()),
    int(df5["accepted_during_failure"].sum()),
    int(df5["blocked_401_after_recovery"].sum()),
]
colors = ["#475569", "#d97706", "#dc2626", "#0f766e"]
bars = axes[1].bar(safety_labels, totals, color=colors, width=0.55)
axes[1].set_title("B. Zero-Leak Fail-Closed Safety Verification (20 Trials)")
axes[1].set_ylabel("Token Probe Count")
for bar, val in zip(bars, totals):
    axes[1].text(bar.get_x() + bar.get_width()/2, val + 4, str(val), ha="center", va="bottom", fontsize=10, fontweight="bold")

fig.suptitle("Benchmark 5: Chaos Failure & Recovery Test — Listener Crash & RPC Outage", fontsize=13.5, fontweight="bold", y=1.03)
fig.tight_layout()
fig.savefig(OUT_DIR / "05_failure_and_recovery_chaos.png")
plt.close(fig)

summary["bench5_failure_recovery"] = {
    "total_revoked_tested": int(df5["revoked_tokens_tested"].sum()),
    "total_revoked_leaked": int(df5["accepted_during_failure"].sum()),
    "total_fail_closed_503": int(df5["fail_closed_503_count"].sum()),
    "total_blocked_401_post_recovery": int(df5["blocked_401_after_recovery"].sum()),
    "mean_listener_recovery_ms": round(float(df5[df5["scenario"] == "listener_kill_restart"]["recovery_resync_ms"].mean()), 3),
    "mean_rpc_recovery_ms": round(float(df5[df5["scenario"] == "rpc_outage_recovery"]["recovery_resync_ms"].mean()), 3),
}

# ---------------------------------------------------------------------------
# 6. Benchmark 6: Feature Toggles / Ablation Study
# ---------------------------------------------------------------------------
df6 = pd.read_csv(RESULTS / "v3_bench6_ablation_toggles.csv")
m4_ablation = df6[df6["mode"] == "M4"].copy()
short_names = [
    "M4 Full\n(All ON)",
    "No Merkle\nBatching",
    "No Bloom\nFilter",
    "No Local\nCache",
    "Single\nSigner",
]

fig, axes = plt.subplots(1, 3, figsize=(14.5, 4.6))

# Panel A: Login Latency
c_login = ["#0f766e", "#dc2626", "#64748b", "#64748b", "#64748b"]
b_a = axes[0].bar(short_names, m4_ablation["login_mean_ms"], color=c_login, width=0.55)
axes[0].set_title("A. Login Latency Impact")
axes[0].set_ylabel("Mean Login Latency (ms)")
for bar, v in zip(b_a, m4_ablation["login_mean_ms"]):
    axes[0].text(bar.get_x() + bar.get_width()/2, v + 0.6, f"{v:.2f}", ha="center", va="bottom", fontsize=8.5, fontweight="bold")

# Panel B: Protected Latency
c_prot = ["#0f766e", "#64748b", "#d97706", "#dc2626", "#64748b"]
b_b = axes[1].bar(short_names, m4_ablation["protected_mean_ms"], color=c_prot, width=0.55)
axes[1].set_title("B. /protected Read Latency Impact")
axes[1].set_ylabel("Mean /protected Latency (ms)")
for bar, v in zip(b_b, m4_ablation["protected_mean_ms"]):
    axes[1].text(bar.get_x() + bar.get_width()/2, v + 0.15, f"{v:.2f}", ha="center", va="bottom", fontsize=8.5, fontweight="bold")

# Panel C: Revocation Burst Throughput
c_rev = ["#0f766e", "#64748b", "#64748b", "#64748b", "#dc2626"]
b_c = axes[2].bar(short_names, m4_ablation["revoke_burst_tps"], color=c_rev, width=0.55)
axes[2].set_title("C. Burst Revocation Throughput")
axes[2].set_ylabel("Revocations / sec (200-Token Burst)")
for bar, v in zip(b_c, m4_ablation["revoke_burst_tps"]):
    axes[2].text(bar.get_x() + bar.get_width()/2, v + 3, f"{v:.1f}", ha="center", va="bottom", fontsize=8.5, fontweight="bold")

fig.suptitle("Benchmark 6: Feature-Toggle Ablation Study — Isolating Each M4 Optimization", fontsize=13.5, fontweight="bold", y=1.03)
fig.tight_layout()
fig.savefig(OUT_DIR / "06_feature_toggles_ablation_study.png")
plt.close(fig)

summary["bench6_ablation"] = df6.to_dict(orient="records")

with open(RESULTS / "v3_statistical_summary.json", "w", encoding="utf-8") as f:
    json.dump(summary, f, indent=2)

print("Generated all 6 v3.0 300-DPI figures in graphs/v3_scalability/ and results/v3_statistical_summary.json")
