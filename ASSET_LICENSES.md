# Assets and licences

| Asset | Source | Licence |
| --- | --- | --- |
| Reel symbols (`src/assets/symbols/`) | Modelled and rendered for this project. Geometry and materials are procedural, all in `blender/symbols.py`; no third-party models or textures. | Original work |
| Studio backdrop and reel frame (`src/assets/set/`) | Modelled and rendered for this project, all procedural, in `blender/set.py`; no third-party models, textures or HDRIs. | Original work |
| Lettering on the symbols | Unbounded Black (`blender/fonts/Unbounded-900.ttf`), converted from the Fontsource package | SIL Open Font License 1.1 |
| UI fonts | Unbounded and Hanken Grotesk, via Fontsource | SIL Open Font License 1.1 |
| Sound effects and music | Synthesised at runtime with the Web Audio API (`src/game/audio.ts`). There are no audio files. | Original work |
| Particles, glows, meter, equaliser | Drawn at runtime with PixiJS Graphics | Original work |
| Spine coin (`public/spine/`) | Esoteric Software's runtime example (`spine-runtimes/examples/coin`), re-skinned | Spine Runtimes License. Shipping a product with the Spine runtimes needs a Spine Editor licence. |
| Blender | Used through the `bpy` Python module to render the symbols | GPL (the tool; its output is not covered) |

Libraries are listed in `package.json` with their own licences (PixiJS, GSAP, React, Redux Toolkit: MIT or equivalent permissive terms; GSAP under its standard "no charge" licence).
