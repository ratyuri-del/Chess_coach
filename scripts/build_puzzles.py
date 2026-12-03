#!/usr/bin/env python3
"""Pick a training set from the Lichess puzzle database (CC0).
Usage: build_puzzles.py lichess_db_puzzle.csv www/puzzles.json"""
import csv, json, sys, datetime
THEMES = ['hangingPiece','fork','mateIn1','mateIn2','pin','skewer','discoveredAttack','quietMove','defensiveMove']
PER_BAND = 30            # puzzles per theme per 100-point rating band
BANDS = range(400, 2800, 100)
out = {t: {b: [] for b in BANDS} for t in THEMES}
n = 0
with open(sys.argv[1], newline='', encoding='utf-8') as f:
    for row in csv.DictReader(f):
        try:
            rating = int(row['Rating']); pop = int(row['Popularity']); plays = int(row['NbPlays']); rd = int(row['RatingDeviation'])
        except (ValueError, KeyError):
            continue
        if pop < 85 or plays < 300 or rd > 90:
            continue
        band = rating // 100 * 100
        if band not in out[THEMES[0]]:
            continue
        themes = row['Themes'].split()
        for t in THEMES:
            if t in themes and len(out[t][band]) < PER_BAND:
                out[t][band].append([row['PuzzleId'], row['FEN'], row['Moves'], rating])
                n += 1
res = {'built': datetime.date.today().isoformat(), 'source': 'Lichess puzzle database, CC0',
       'themes': {t: [p for b in BANDS for p in out[t][b]] for t in THEMES}}
with open(sys.argv[2], 'w') as f:
    json.dump(res, f, separators=(',', ':'))
print('puzzles written:', n, {t: len(v) for t, v in res['themes'].items()})
