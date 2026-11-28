#!/usr/bin/env python3
"""Pack the rendered symbols (blender/symbols.py) into one atlas.

    python3 scripts/pack-symbols.py [art/symbols]

Every symbol keeps its full square cell, so all of them share one anchor and one scale in the
game. Writes src/assets/symbols/atlas.webp (full size), atlas-sm.webp (half size, for phones and
Lite mode) and atlas.json with each frame's position as a fraction of the image, which makes the
same data valid for both sizes.
"""
import json, os, sys
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'art', 'symbols')
OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets', 'symbols')
# Same order as SYMBOLS in src/engine/config.ts.
NAMES = ['ten', 'jack', 'queen', 'king', 'ace', 'cassette', 'vinyl', 'headphones', 'microphone', 'wild', 'scatter']
COLS = 4

os.makedirs(OUT, exist_ok=True)
tiles = [Image.open(os.path.join(SRC, f'{n}.png')).convert('RGBA') for n in NAMES]
cell = tiles[0].width
rows = -(-len(tiles) // COLS)
atlas = Image.new('RGBA', (cell * COLS, cell * rows), (0, 0, 0, 0))
frames = {}
for i, (name, tile) in enumerate(zip(NAMES, tiles)):
    assert tile.size == (cell, cell), f'{name} is not {cell}px square'
    x, y = (i % COLS) * cell, (i // COLS) * cell
    atlas.paste(tile, (x, y))
    frames[name] = [x / atlas.width, y / atlas.height, cell / atlas.width, cell / atlas.height]

atlas.save(os.path.join(OUT, 'atlas.webp'), quality=86, method=6)
atlas.resize((atlas.width // 2, atlas.height // 2), Image.LANCZOS).save(os.path.join(OUT, 'atlas-sm.webp'), quality=86, method=6)
json.dump({'cell': cell, 'width': atlas.width, 'height': atlas.height, 'frames': frames},
          open(os.path.join(OUT, 'atlas.json'), 'w'), separators=(',', ':'))
for f in ('atlas.webp', 'atlas-sm.webp', 'atlas.json'):
    print(f, os.path.getsize(os.path.join(OUT, f)) // 1024, 'KB')
