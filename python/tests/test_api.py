"""Backend API: every endpoint (happy path, validation failure, not found),
the WebSocket protocol, migration idempotency and the sweep lifecycle."""

from __future__ import annotations

import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from api.config import Settings
from api.db import Database
from api.main import create_app
from api.models import TELEMETRY_COLUMNS

FIXTURES = Path(__file__).parent / "api_fixtures"


def make_settings(tmp: Path, **kw: Any) -> Settings:
    return Settings(
        db_path=tmp / "swarm.db",
        log_dir=tmp / "logs",
        robots_path=FIXTURES / "robots_min.json",
        cors_origins=("http://localhost:5174",),
        sweep_workers=2,
        **kw,
    )


@pytest.fixture()
def client(tmp_path: Path) -> Iterator[TestClient]:
    app = create_app(make_settings(tmp_path))
    with TestClient(app) as c:
        yield c


def err(resp: Any) -> dict[str, Any]:
    body = resp.json()
    assert set(body) == {"error"}, body
    assert {"code", "message", "details"} <= set(body["error"])
    out: dict[str, Any] = body["error"]
    return out


# ------------------------------------------------------------------ core


def test_health(client: TestClient) -> None:
    r = client.get("/api/health")
    assert r.status_code == 200
    h = r.json()
    assert h["status"] == "ok" and h["db"]["ok"] and h["db"]["schema_version"] >= 1
    assert len(h["params"]["sha256"]) == 64 and h["robots"] == 1


def test_params_is_the_shared_file(client: TestClient) -> None:
    from sim.params import load_params, params_sha256

    r = client.get("/api/params")
    assert r.status_code == 200
    body = r.json()
    assert body["sha256"] == params_sha256()
    on_disk = load_params()
    assert body["params"]["presets"].keys() == on_disk["presets"].keys()
    assert body["params"]["assumptions"]["tickSeconds"]["status"] == "assumption"


def test_robots_and_not_found(client: TestClient) -> None:
    r = client.get("/api/robots")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1 and body["items"][0]["class"] == "ground"
    assert body["gaps"] == {"test-bot": ["mass_g", "battery_min"]}
    assert client.get("/api/robots/test-bot").json()["name"] == "Test Bot"
    e = err(client.get("/api/robots/nope"))
    assert e["code"] == "not_found"


def test_presets_are_derived_from_catalogue(client: TestClient) -> None:
    body = client.get("/api/presets").json()
    assert {a["id"] for a in body["arenas"]} == {
        "arena:foraging",
        "arena:corridor",
        "arena:scattered",
        "arena:crowd",
    }
    (c,) = body["comms"]
    # 10 m range at 0.05 m per cell = 200 cells, clamped to the 60-cell maximum.
    assert c["comms_radius_cells"] == 60 and c["comms_radius_clamped"] is True
    # 0.25 m/s * 0.05 s per tick / 0.05 m per cell = 0.25 cells per tick.
    assert c["speed_cells_per_tick"] == pytest.approx(0.25) and c["speed_clamped"] is False
    assert c["bitrate_kbps"] == 250 and c["source"] == "robots.json"


def test_bandwidth_endpoint(client: TestClient) -> None:
    r = client.get(
        "/api/bandwidth",
        params={"bit_depth": 8, "patch_size": 5, "msg_hz": 10, "neighbours": 4, "platform_id": "test-bot"},
    )
    assert r.status_code == 200
    b = r.json()
    assert b["patch_bits"] == 25 * 8 * 2 + 120
    assert b["demand_bps"] == b["patch_bits"] * 10
    assert b["available_bps"] == pytest.approx(250_000 * 0.5 / 5)
    assert b["utilisation_pct"] == pytest.approx(b["demand_bps"] / b["available_bps"] * 100)
    assert (
        err(
            client.get(
                "/api/bandwidth", params={"bit_depth": 20, "patch_size": 5, "msg_hz": 10, "neighbours": 0}
            )
        )["code"]
        == "validation_error"
    )
    assert (
        client.get(
            "/api/bandwidth",
            params={"bit_depth": 8, "patch_size": 5, "msg_hz": 10, "neighbours": 0, "platform_id": "x"},
        ).status_code
        == 404
    )


def test_unknown_route_uses_envelope(client: TestClient) -> None:
    r = client.get("/api/does-not-exist")
    assert r.status_code == 404 and err(r)["code"] == "not_found"


def test_cors_only_allows_dev_origin(client: TestClient) -> None:
    ok = client.options(
        "/api/health", headers={"Origin": "http://localhost:5174", "Access-Control-Request-Method": "GET"}
    )
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:5174"
    bad = client.options(
        "/api/health", headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "GET"}
    )
    assert "access-control-allow-origin" not in bad.headers


# ------------------------------------------------------------------ runs


def create_run(client: TestClient, **kw: Any) -> str:
    body = {"preset": "foraging", "seed": 7, "robots": 5, **kw}
    r = client.post("/api/runs", json=body)
    assert r.status_code == 201, r.text
    run_id: str = r.json()["run_id"]
    return run_id


def test_run_validation(client: TestClient) -> None:
    cases = [
        ({"preset": "nope", "seed": 1, "robots": 5}, "Unknown preset"),
        ({"preset": "foraging", "seed": -1, "robots": 5}, "seed"),
        ({"preset": "foraging", "seed": 1, "robots": 5000}, "robots"),
        (
            {"preset": "foraging", "seed": 1, "robots": 5, "overrides": {"comms": {"quantBits": 40}}},
            "quantBits",
        ),
        (
            {"preset": "foraging", "seed": 1, "robots": 5, "overrides": {"grid": {"width": 9}}},
            "may only touch",
        ),
        (
            {"preset": "foraging", "seed": 1, "robots": 5, "overrides": {"comms": {"bogus": 1}}},
            "unknown keys",
        ),
        ({"preset": "foraging", "seed": 1, "robots": 5, "overrides": {"robots": 5}}, "top-level `robots`"),
        ({"preset": "foraging", "seed": 1, "robots": 5, "platform_id": "nope"}, "platform"),
        ({"preset": "foraging", "seed": 1, "robots": 5, "extra": True}, "extra"),
    ]
    for body, needle in cases:
        r = client.post("/api/runs", json=body)
        assert r.status_code == 422, (body, r.text)
        e = err(r)
        assert e["code"] == "validation_error"
        assert needle.lower() in (e["message"] + str(e["details"])).lower(), (needle, e)


def rows(ticks: range) -> list[list[float]]:
    return [[t, 100, 400, 0, 2, t // 100, t / 1000, 3.5, 0] for t in ticks]


def test_run_lifecycle_over_websocket(client: TestClient) -> None:
    run_id = create_run(client, platform_id="test-bot", overrides={"comms": {"quantBits": 8}})
    with client.websocket_connect("/api/stream") as ws:
        ws.send_json({"type": "hello", "v": 1, "session_id": "sess-test", "page": "Simulator"})
        hello = ws.receive_json()
        assert hello["type"] == "hello" and hello["telemetry_columns"] == list(TELEMETRY_COLUMNS)
        ws.send_json({"type": "ping", "t": 1.5})
        assert ws.receive_json() == {"type": "pong", "t": 1.5}
        ws.send_json(
            {
                "type": "telemetry",
                "run_id": run_id,
                "rows": rows(range(1, 1001)),
                "keyframes": [
                    {"tick": 500, "crc": 1234, "collected": 5},
                    {"tick": 1000, "crc": 5678, "collected": 10},
                ],
                "events": [
                    {"seq": 0, "tick": 300, "event": {"kind": "set", "path": "comms.quantBits", "value": 4}}
                ],
            }
        )
        assert ws.receive_json() == {"type": "ack", "run_id": run_id, "through_tick": 1000}
        ws.send_json({"type": "telemetry", "run_id": run_id, "rows": [[1, 2, 3]]})
        assert ws.receive_json()["type"] == "error"
        ws.send_json({"type": "nonsense"})
        assert ws.receive_json()["code"] == "bad_message"
        ws.send_json({"type": "run_state", "run_id": run_id, "state": "finished", "tick": 1000})
        assert ws.receive_json()["status"] == "finished"
        ws.send_json({"type": "telemetry", "run_id": run_id, "rows": rows(range(1001, 1002))})
        assert ws.receive_json()["code"] == "run_closed"

    listed = client.get("/api/runs").json()
    assert listed["total"] == 1 and listed["items"][0]["id"] == run_id
    detail = client.get(f"/api/runs/{run_id}", params={"max_points": 100}).json()
    assert detail["status"] == "finished" and detail["ticks"] == 1000 and detail["params_current"]
    assert detail["series"]["stride"] == 10 and detail["series"]["tick"][-1] == 1000
    assert [k["tick"] for k in detail["keyframes"]] == [500, 1000]
    assert detail["events"][0]["event"]["path"] == "comms.quantBits"
    assert detail["summary"]["rx_bytes"] == 400 * 1000

    p = client.patch(f"/api/runs/{run_id}", json={"name": "Kept", "saved": True}).json()
    assert p["saved"] and p["name"] == "Kept"
    assert client.get("/api/runs", params={"saved": True}).json()["total"] == 1
    assert client.patch("/api/runs/run_nope", json={"saved": True}).status_code == 404
    assert client.get("/api/runs", params={"sort": "bogus"}).status_code == 422
    assert client.delete(f"/api/runs/{run_id}").status_code == 204
    assert err(client.get(f"/api/runs/{run_id}"))["code"] == "not_found"
    assert client.delete(f"/api/runs/{run_id}").status_code == 404


def test_websocket_refuses_foreign_origin(client: TestClient) -> None:
    from starlette.websockets import WebSocketDisconnect

    with (
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect("/api/stream", headers={"origin": "http://evil.example"}) as ws,
    ):
        ws.receive_json()


def test_run_ends_when_its_tab_goes_away(client: TestClient) -> None:
    run_id = create_run(client)
    with client.websocket_connect("/api/stream") as ws:
        ws.send_json({"type": "hello", "v": 1, "session_id": "sess-gone", "page": "Simulator"})
        ws.receive_json()
        ws.send_json({"type": "telemetry", "run_id": run_id, "rows": rows(range(1, 41))})
        assert ws.receive_json()["through_tick"] == 40
        ws.close(code=1001)  # the page was closed or reloaded
    for _ in range(50):
        run = client.get(f"/api/runs/{run_id}").json()
        if run["status"] != "running":
            break
        time.sleep(0.02)
    assert run["status"] == "finished" and run["ticks"] == 40


def test_empty_run_is_not_kept(client: TestClient) -> None:
    run_id = create_run(client)
    with client.websocket_connect("/api/stream") as ws:
        ws.send_json({"type": "run_state", "run_id": run_id, "state": "finished", "tick": 0})
        ws.receive_json()
    assert client.get(f"/api/runs/{run_id}").status_code == 404


# ------------------------------------------------------------------ events


def test_events_closed_schema(client: TestClient) -> None:
    body = {
        "session_id": "sess-1",
        "events": [
            {"t": 1, "kind": "nav", "page": "Simulator"},
            {"t": 2, "kind": "click", "page": "Simulator", "control": "Run", "context": {"robots": 20}},
            {
                "t": 3,
                "kind": "set",
                "page": "Simulator",
                "control": "Bit depth",
                "from": "float32",
                "to": "8-bit",
            },
            {
                "t": 4,
                "kind": "gesture",
                "page": "Simulator",
                "gesture": "zoom",
                "summary": "canvas zoom 1.0x -> 2.4x",
            },
            {"t": 5, "kind": "error", "page": "Simulator", "message": "boom"},
            {"t": 6, "kind": "telepathy", "page": "Simulator"},
            {"t": 7, "kind": "nav", "page": "Simulator", "password": "hunter2"},
        ],
    }
    r = client.post("/api/events", json=body)
    assert r.status_code == 200
    assert r.json() == {"accepted": 5, "rejected": 2}
    assert client.post("/api/events", json={"session_id": "x", "events": []}).status_code == 422


def test_body_size_limit(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path, max_body_bytes=200))
    with TestClient(app) as c:
        r = c.post(
            "/api/events",
            json={"session_id": "sess-1", "events": [{"t": 1, "kind": "nav", "page": "x" * 300}]},
        )
        assert r.status_code == 413 and err(r)["code"] == "payload_too_large"


def test_rate_limit(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path, rate_limit_per_minute=3))
    with TestClient(app) as c:
        codes = [
            c.post("/api/events", json={"session_id": "sess-1", "events": []}).status_code for _ in range(5)
        ]
        assert codes[3:] == [429, 429]


# ------------------------------------------------------------------ sweeps


def wait_for(client: TestClient, sweep_id: str, statuses: set[str], timeout: float = 120) -> dict[str, Any]:
    t0 = time.time()
    while time.time() - t0 < timeout:
        body: dict[str, Any] = client.get(f"/api/sweeps/{sweep_id}").json()
        if body["status"] in statuses:
            return body
        time.sleep(0.2)
    raise AssertionError(f"sweep {sweep_id} never reached {statuses}")


def test_sweep_lifecycle(client: TestClient) -> None:
    req = {
        "preset": "foraging",
        "sizes": [5],
        "seeds": [1, 2],
        "ticks": 60,
        "bit_depths": [8, 32],
        "platform_id": "test-bot",
    }
    r = client.post("/api/sweeps", json=req)
    assert r.status_code == 202
    sweep_id = r.json()["sweep_id"]
    with client.websocket_connect("/api/stream") as ws:
        ws.send_json({"type": "hello", "v": 1, "session_id": "sess-sweep"})
        ws.receive_json()
        body = wait_for(client, sweep_id, {"finished", "failed"})
    assert body["status"] == "finished" and body["done"] == body["total"] == 4
    m = body["results"][0]["metrics"]
    assert m["bits_sent"] == m["tx_bytes"] * 8 and 0 <= m["delivery_ratio"] <= 1
    f32 = next(x for x in body["results"] if x["bit_depth"] == 32)["metrics"]
    q8 = next(x for x in body["results"] if x["bit_depth"] == 8)["metrics"]
    assert f32["tx_bytes"] > q8["tx_bytes"] * 3  # 215-byte vs 65-byte frames
    assert f32["field_error_max"] < 1e-5 < q8["field_error_max"]
    listed = client.get("/api/sweeps").json()
    assert listed["total"] == 1 and listed["items"][0]["id"] == sweep_id
    assert client.post(f"/api/sweeps/{sweep_id}/cancel").status_code == 409
    assert client.get("/api/sweeps/nope").status_code == 404


def test_sweep_validation(client: TestClient) -> None:
    base = {"preset": "foraging", "sizes": [5], "seeds": [1], "ticks": 50, "bit_depths": [8]}
    for patch, needle in [
        ({"preset": "nope"}, "preset"),
        ({"bit_depths": [40]}, "quantBits"),
        ({"ticks": 10_000_000}, "ticks"),
        ({"sizes": [1000]}, "sizes"),
        ({"platform_id": "nope"}, "platform"),
        ({"sizes": [5, 6, 7, 8, 9, 10], "seeds": list(range(20)), "bit_depths": [2, 4, 6, 8]}, "at most"),
    ]:
        r = client.post("/api/sweeps", json={**base, **patch})
        assert r.status_code == 422, (patch, r.text)
        assert needle.lower() in (err(r)["message"] + str(err(r)["details"])).lower()


def test_sweep_cancel(client: TestClient) -> None:
    req = {"preset": "crowd", "sizes": [50], "seeds": list(range(8)), "ticks": 3000, "bit_depths": [8]}
    sweep_id = client.post("/api/sweeps", json=req).json()["sweep_id"]
    wait_for(client, sweep_id, {"running"})
    assert client.post(f"/api/sweeps/{sweep_id}/cancel").status_code == 200
    body = wait_for(client, sweep_id, {"cancelled"})
    assert body["done"] < body["total"]


# ------------------------------------------------------------------ persistence and migrations


def test_restart_marks_interrupted_and_keeps_data(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    with TestClient(create_app(settings)) as c:
        run_id = create_run(c)
        with c.websocket_connect("/api/stream") as ws:
            ws.send_json({"type": "telemetry", "run_id": run_id, "rows": rows(range(1, 51))})
            ws.receive_json()
        db = Database(settings.db_path)
        with db.write() as conn:  # simulate a sweep caught mid-flight by a crash
            conn.execute(
                "INSERT INTO sweeps (id, created_at, status, request, params_sha256, total) VALUES "
                '(\'sweep_dead\', \'now\', \'running\', \'{"preset":"foraging","sizes":[5],"seeds":[1],"ticks":10,"bit_depths":[8]}\', \'x\', 1)'
            )
    with TestClient(create_app(settings)) as c2:  # "restart"
        run = c2.get(f"/api/runs/{run_id}").json()
        assert run["status"] == "interrupted" and run["ticks"] == 50
        assert c2.get("/api/sweeps/sweep_dead").json()["status"] == "interrupted"


def test_migrations_idempotent_and_tamper_evident(tmp_path: Path) -> None:
    db = Database(tmp_path / "m.db")
    assert db.init() == db.init() == db.schema_version()
    with db.write() as c:
        c.execute("UPDATE schema_migrations SET checksum = 'edited' WHERE version = 1")
    with pytest.raises(RuntimeError, match="changed after it was applied"):
        db.init()
    with db.read() as c:
        assert c.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
        assert c.execute("PRAGMA foreign_keys").fetchone()[0] == 1


def test_boot_fails_loudly_on_bad_params(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import json

    import api.catalogue as catalogue_mod
    from sim.params import PARAMS_PATH

    bad = json.loads(PARAMS_PATH.read_text())
    bad["comms"]["patchSize"] = 4
    path = tmp_path / "bad.json"
    path.write_text(json.dumps(bad))
    monkeypatch.setattr(catalogue_mod, "PARAMS_PATH", path)
    with pytest.raises(Exception, match="patchSize must be odd"):
        create_app(make_settings(tmp_path))
