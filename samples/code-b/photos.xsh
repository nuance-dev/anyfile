#!/usr/bin/env xonsh
"""Sorts photos into folders by year, Python and shell in one file."""
from pathlib import Path

$RAISE_SUBPROC_ERROR = True
target = Path($HOME) / "Pictures"

for photo in g`~/Downloads/*.jpg`:
    year = $(date -r @(photo) +%Y).strip()
    folder = target / year
    mkdir -p @(folder)
    mv -v @(photo) @(folder)

counts = {p.name: len(list(p.iterdir())) for p in target.iterdir() if p.is_dir()}
for year, n in sorted(counts.items()):
    print(f"{year}: {n:5} photos")

if !(which notify-send):
    notify-send "Photos" @(f"{sum(counts.values())} in place")
