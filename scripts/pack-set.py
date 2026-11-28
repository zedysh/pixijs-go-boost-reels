#!/usr/bin/env python3
"""Turn the set renders (blender/set.py) into game assets.

    python3 scripts/pack-set.py [art/set]

studio.png -> src/assets/set/studio.webp (1280 px) and studio-sm.webp (640 px, phones and Lite)
frame.png  -> src/assets/set/frame.webp (512 px, drawn as a nine-slice sprite)
"""
import os, sys
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'art', 'set')
OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets', 'set')
os.makedirs(OUT, exist_ok=True)

studio = Image.open(os.path.join(SRC, 'studio.png')).convert('RGB')
studio.save(os.path.join(OUT, 'studio.webp'), quality=72, method=6)
studio.resize((studio.width // 2, studio.height // 2), Image.LANCZOS).save(os.path.join(OUT, 'studio-sm.webp'), quality=72, method=6)
Image.open(os.path.join(SRC, 'frame.png')).convert('RGBA').save(os.path.join(OUT, 'frame.webp'), quality=88, method=6)
for f in ('studio.webp', 'studio-sm.webp', 'frame.webp'):
    print(f, os.path.getsize(os.path.join(OUT, f)) // 1024, 'KB')
