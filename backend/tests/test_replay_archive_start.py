import json
from pathlib import Path

FIXTURES = Path(__file__).parent.parent / "fixtures"


def test_no_completed_race_laps_in_start_snapshot():
    for path in FIXTURES.glob("*_race.jsonl"):
        with path.open() as stream:
            for line in stream:
                row = json.loads(line)
                if row["session_time_ms"] > 0:
                    break
                assert row["type"] != "LapCompleted", (path.stem, row)


def test_silverstone_opening_matches_recorded_timing():
    path = FIXTURES / "silverstone_2026_race.jsonl"
    events = [json.loads(line) for line in path.read_text().splitlines()]
    initial = [e for e in events if e["session_time_ms"] == 0]
    grid = {e["payload"]["position"]: e["driver_id"] for e in initial if e["type"] == "PositionChanged"}
    assert len(grid) == 22 and grid[1] == "ANT"
    assert not any(e["type"] in ("PitIn", "IntervalUpdated", "GapUpdated") for e in initial)
    laps = [e for e in events if e["type"] == "LapCompleted"]
    assert laps[0]["lap"] == 1
    assert 95_000 < laps[0]["session_time_ms"] < 98_000
    assert [e["lap"] for e in laps if e["driver_id"] == "VER"][:5] == [1, 2, 3, 4, 5]
    assert len({(e["driver_id"], e["lap"]) for e in laps}) == len(laps)
    yellow = next(e for e in events if e["session_time_ms"] > 0 and e["payload"].get("message") == "YELLOW IN TRACK SECTOR 7")
    assert yellow["session_time_ms"] == 42_946
    positions = json.loads(path.with_suffix(".positions.json").read_text())
    leader = positions["drivers"][grid[1]]
    assert leader[160] == leader[170] and leader[180] != leader[185]
