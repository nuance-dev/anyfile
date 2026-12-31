"""Fetches nothing, predicts tides: a sum of a few cosines."""
from __future__ import annotations

import argparse
import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone


@dataclass(frozen=True)
class Constituent:
    name: str
    amplitude: float  # metres
    speed: float      # degrees per hour
    phase: float      # degrees


HARBOUR = [
    Constituent("M2", 1.42, 28.984104, 112.0),
    Constituent("S2", 0.48, 30.0, 151.0),
    Constituent("K1", 0.11, 15.041069, 44.0),
]
EPOCH = datetime(2024, 1, 1, tzinfo=timezone.utc)


def height(at: datetime, parts: list[Constituent] = HARBOUR, mean: float = 2.1) -> float:
    hours = (at - EPOCH) / timedelta(hours=1)
    return mean + sum(c.amplitude * math.cos(math.radians(c.speed * hours - c.phase)) for c in parts)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hours", type=int, default=24)
    args = parser.parse_args()
    for h in range(args.hours):
        at = EPOCH + timedelta(hours=h)
        level = height(at)
        print(f"{at:%H:%M}  {level:5.2f} m  {'~' * round(level * 10)}")


if __name__ == "__main__":
    main()
