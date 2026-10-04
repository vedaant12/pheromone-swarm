"""Regenerate the paper's sweep numbers and figures from pinned seeds.

    npm run paper            # full grid (about a minute on a laptop)
    npm run paper -- --quick # 2 seeds, 1000 ticks: a smoke test of the pipeline

Runs the same Python simulator the backend's sweeps use (``api.sweep_worker``),
on a fixed grid of platforms, swarm sizes, bit depths and seeds, and writes to
``docs/paper/``:

- ``runs.csv``      one row per run (no timings, so reruns are byte-identical)
- ``summary.csv``   mean and standard deviation per (platform, robots, bits)
- ``summary.md``    the same as readable tables, plus the headline sentences
- ``figures/*.svg`` delivery ratio, radio use, food delivered, encoding error
- ``manifest.json`` params hash, catalogue hash, git commit, date, versions, grid

The light-theme chart colours are read from ``src/styles/tokens.css`` so the
figures match the app.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import platform
import re
import statistics
import subprocess
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "python"))

import matplotlib  # noqa: E402

matplotlib.use("svg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

from api.catalogue import derive_comms_presets, load_catalogue  # noqa: E402
from api.sweep_worker import run_job  # noqa: E402
from sim.params import PARAMS_PATH, load_params, params_sha256  # noqa: E402

OUT = ROOT / "docs" / "paper"
ROBOTS_JSON = ROOT / "data" / "robots.json"

# The pinned grid. Changing it changes the paper; keep it in the manifest.
GRID: dict[str, Any] = {
    "preset": "crowd",
    # A fast radio, a slow one with the same range, and a slow short-range one.
    "platforms": ["crazyflie-2-1", "thymio-ii", "e-puck"],
    "robots": [10, 25, 50],
    "bit_depths": [4, 8, 32],
    "seeds": [1, 2, 3, 4, 5],
    "ticks": 2000,
    # Each platform supplies its radio (bitrate and range) only. Speed is held at
    # the default for every platform, so differences come from the radio alone.
    "speed": "default",
}
QUICK = {"seeds": [1, 2], "ticks": 1000}

METRICS = [
    ("delivery_ratio", "Messages delivered", "%", 100.0),
    ("utilisation_pct", "Radio use (model)", "%", 1.0),
    ("collected", "Food delivered", "units", 1.0),
    ("field_error_mean", "Mean encoding error", "scent units", 1.0),
    ("demand_kbps_per_robot", "Sent per robot", "kbit/s", 1.0),
    ("mean_degree", "Mean neighbours", "", 1.0),
]


def bits_label(b: int) -> str:
    return "float32" if b == 32 else f"{b}-bit"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def git_commit() -> str:
    try:
        out = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True)
        dirty = subprocess.run(["git", "status", "--porcelain"], cwd=ROOT, capture_output=True, text=True).stdout
        return out.stdout.strip() + ("-dirty" if dirty.strip() else "")
    except (OSError, subprocess.CalledProcessError):
        return "none (not a git repository)"


def chart_colours() -> dict[int, str]:
    """Bit depth -> light-theme chart colour, mirroring the Experiments page."""
    css = (ROOT / "src" / "styles" / "tokens.css").read_text()
    light = css[css.index("[data-theme='light']") :]

    def token(name: str) -> str:
        m = re.search(rf"--{name}:\s*(#[0-9a-fA-F]{{6}})", light)
        if not m:
            raise SystemExit(f"tokens.css has no light value for --{name}")
        return m.group(1)

    return {8: token("chart-food"), 32: token("chart-home"), 4: token("chart-3")}


def run_grid(grid: dict[str, Any], workers: int) -> list[dict[str, Any]]:
    params = load_params()
    presets = {p.robot_id: p for p in derive_comms_presets(load_catalogue(ROBOTS_JSON), params)}
    jobs: list[dict[str, Any]] = []
    for pid in grid["platforms"]:
        p = presets.get(pid)
        if p is None or p.bitrate_kbps is None:
            raise SystemExit(f"platform {pid!r} is missing from the catalogue or has no published bitrate")
        plat = {
            "bitrate_kbps": p.bitrate_kbps,
            "comms_radius_cells": p.comms_radius_cells,
            "speed_cells_per_tick": params["robot"]["speed"] if grid["speed"] == "default" else p.speed_cells_per_tick,
        }
        for n in grid["robots"]:
            for b in grid["bit_depths"]:
                for seed in grid["seeds"]:
                    jobs.append(
                        {
                            "preset": grid["preset"],
                            "robots": n,
                            "seed": seed,
                            "ticks": grid["ticks"],
                            "bit_depth": b,
                            "platform": plat,
                            "_platform_id": pid,
                            "_platform_label": p.label,
                            "_bitrate_kbps": p.bitrate_kbps,
                            "_radius": p.comms_radius_cells,
                        }
                    )
    print(f"paper: {len(jobs)} runs on {workers} worker processes", flush=True)
    rows: list[dict[str, Any]] = []
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for k, (job, res) in enumerate(zip(jobs, pool.map(run_job, jobs), strict=True), 1):
            m = res["metrics"]
            rows.append(
                {
                    "platform_id": job["_platform_id"],
                    "platform": job["_platform_label"],
                    "bitrate_kbps": job["_bitrate_kbps"],
                    "comms_radius_cells": job["_radius"],
                    "robots": job["robots"],
                    "bit_depth": job["bit_depth"],
                    "seed": job["seed"],
                    "ticks": job["ticks"],
                    **m,
                }
            )
            if k % 15 == 0 or k == len(jobs):
                print(f"paper: {k}/{len(jobs)} runs done", flush=True)
    return rows


def fmt(v: float) -> str:
    if v == 0:
        return "0"
    a = abs(v)
    if a >= 100:
        return f"{v:.0f}"
    if a >= 1:
        return f"{v:.2f}"
    if a >= 0.01:
        return f"{v:.3f}"
    return f"{v:.2e}"


def summarise(rows: list[dict[str, Any]], grid: dict[str, Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for pid in grid["platforms"]:
        for n in grid["robots"]:
            for b in grid["bit_depths"]:
                group = [r for r in rows if r["platform_id"] == pid and r["robots"] == n and r["bit_depth"] == b]
                s: dict[str, Any] = {
                    "platform_id": pid,
                    "platform": group[0]["platform"],
                    "robots": n,
                    "bit_depth": b,
                    "runs": len(group),
                }
                for key, _, _, scale in METRICS:
                    vals = [float(r[key]) * scale for r in group if r[key] is not None]
                    s[f"{key}_mean"] = statistics.fmean(vals) if vals else None
                    s[f"{key}_sd"] = statistics.stdev(vals) if len(vals) > 1 else 0.0
                out.append(s)
    return out


def write_csv(path: Path, rows: list[dict[str, Any]]) -> None:
    with path.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        for r in rows:
            w.writerow({k: (repr(v) if isinstance(v, float) else v) for k, v in r.items()})


def figure(summary: list[dict[str, Any]], grid: dict[str, Any], key: str, title: str, unit: str, colours: dict[int, str]) -> Path:
    plats = grid["platforms"]
    fig, axes = plt.subplots(1, len(plats), figsize=(3.4 * len(plats), 3.0), sharey=True)
    axes = np.atleast_1d(axes)
    for ax, pid in zip(axes, plats, strict=True):
        rows = [s for s in summary if s["platform_id"] == pid]
        for b in grid["bit_depths"]:
            pts = [s for s in rows if s["bit_depth"] == b]
            xs = [s["robots"] for s in pts]
            ys = [s[f"{key}_mean"] for s in pts]
            es = [s[f"{key}_sd"] for s in pts]
            ax.errorbar(xs, ys, yerr=es, color=colours[b], lw=2, marker="o", ms=5, capsize=3, label=bits_label(b))
        if key == "utilisation_pct":
            ax.axhline(100, color="#b42318", lw=1, ls=":")
            ax.text(grid["robots"][0], 100, " budget", color="#b42318", va="bottom", fontsize=8)
        ax.set_title(rows[0]["platform"], fontsize=10)
        ax.set_xlabel("robots")
        ax.set_xticks(grid["robots"])
        ax.grid(axis="y", color="#e9e2d5", lw=0.8)
        ax.spines[["top", "right"]].set_visible(False)
    axes[0].set_ylabel(f"{title} ({unit})" if unit else title)
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="lower center", ncol=len(labels), frameon=False, fontsize=9)
    fig.suptitle(f"{title}, mean ± sd over {len(grid['seeds'])} seeds", fontsize=11)
    fig.tight_layout(rect=(0, 0.07, 1, 1))
    path = OUT / "figures" / f"{key}.svg"
    # Fixed metadata and hash salt so reruns produce identical files.
    plt.rcParams["svg.hashsalt"] = "pheromone-swarm"
    fig.savefig(path, metadata={"Date": None, "Creator": None})
    plt.close(fig)
    return path


def headline(summary: list[dict[str, Any]], grid: dict[str, Any]) -> list[str]:
    lines: list[str] = []
    n = max(grid["robots"])
    for pid in grid["platforms"]:
        by = {s["bit_depth"]: s for s in summary if s["platform_id"] == pid and s["robots"] == n}
        if 8 not in by or 32 not in by:
            continue
        a, f = by[8], by[32]
        lines.append(
            f"- {a['platform']}, {n} robots: radio use {fmt(a['utilisation_pct_mean'])}% at 8-bit vs "
            f"{fmt(f['utilisation_pct_mean'])}% at float32; messages delivered {fmt(a['delivery_ratio_mean'])}% vs "
            f"{fmt(f['delivery_ratio_mean'])}%; food delivered {fmt(a['collected_mean'])} ± {fmt(a['collected_sd'])} vs "
            f"{fmt(f['collected_mean'])} ± {fmt(f['collected_sd'])}."
        )
    return lines


def write_markdown(summary: list[dict[str, Any]], grid: dict[str, Any], manifest: dict[str, Any]) -> None:
    md = [
        "# Paper results",
        "",
        f"Generated by `npm run paper` on {manifest['generated_at']}. Do not edit by hand.",
        "",
        f"- Params: `shared/sim_params.json`, sha256 `{manifest['params_sha256'][:16]}…`",
        f"- Robot catalogue: `data/robots.json`, sha256 `{manifest['robots_sha256'][:16]}…`",
        f"- Code version: {manifest['git_commit']}",
        f"- Arena `{grid['preset']}`, {grid['ticks']} ticks per run, seeds {grid['seeds']}, {manifest['runs']} runs.",
        "- Each platform supplies its radio only (nominal bitrate and comms radius from the catalogue);",
        "  robot speed is held at the default for all platforms so the radio is the only difference.",
        "",
        "## Headline",
        "",
        *headline(summary, grid),
        "",
        "Radio use is the bandwidth model (demand against nominal bitrate × efficiency, shared with the measured",
        "neighbours). Messages delivered is measured in the simulation's channel model.",
        "",
    ]
    for pid in grid["platforms"]:
        rows = [s for s in summary if s["platform_id"] == pid]
        md += [
            f"## {rows[0]['platform']}",
            "",
            "| Robots | Bits | Runs | Delivered | Radio use | Food | Encoding error | Neighbours |",
            "|---:|---|---:|---:|---:|---:|---:|---:|",
        ]
        for s in rows:

            def ms(k: str, s: dict[str, Any] = s) -> str:
                return f"{fmt(s[k + '_mean'])} ± {fmt(s[k + '_sd'])}"

            md.append(
                f"| {s['robots']} | {bits_label(s['bit_depth'])} | {s['runs']} | {ms('delivery_ratio')}% | "
                f"{ms('utilisation_pct')}% | {ms('collected')} | {ms('field_error_mean')} | {ms('mean_degree')} |"
            )
        md.append("")
    md += ["## Figures", ""]
    for key, title, _, _ in METRICS[:4]:
        md += [f"![{title}](figures/{key}.svg)", ""]
    (OUT / "summary.md").write_text("\n".join(md))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--quick", action="store_true", help="2 seeds and 1000 ticks, to test the pipeline")
    ap.add_argument("--workers", type=int, default=6)
    args = ap.parse_args()
    grid = {**GRID, **(QUICK if args.quick else {})}
    (OUT / "figures").mkdir(parents=True, exist_ok=True)

    t0 = time.perf_counter()
    rows = run_grid(grid, args.workers)
    summary = summarise(rows, grid)
    colours = chart_colours()
    write_csv(OUT / "runs.csv", rows)
    write_csv(OUT / "summary.csv", summary)
    for key, title, unit, _ in METRICS[:4]:
        figure(summary, grid, key, title, unit, colours)
    manifest = {
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "command": "npm run paper" + (" -- --quick" if args.quick else ""),
        "params_path": str(PARAMS_PATH.relative_to(ROOT)),
        "params_sha256": params_sha256(),
        "params_schema_version": load_params()["schemaVersion"],
        "robots_sha256": sha256(ROBOTS_JSON),
        "git_commit": git_commit(),
        "python": sys.version.split()[0],
        "numpy": np.__version__,
        "matplotlib": matplotlib.__version__,
        "machine": f"{platform.system()} {platform.machine()}",
        "grid": grid,
        "runs": len(rows),
        "wall_seconds": round(time.perf_counter() - t0, 1),
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    write_markdown(summary, grid, manifest)
    print(f"paper: wrote {OUT.relative_to(ROOT)}/ in {manifest['wall_seconds']} s", flush=True)
    for line in headline(summary, grid):
        print(line)


if __name__ == "__main__":
    main()
