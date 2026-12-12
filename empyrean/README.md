# EMPYREAN · *missa pro luce*

A four-and-a-half-minute real-time film in seven movements, in one HTML file.
Open `index.html` in a desktop browser with WebGL2, turn the sound on and press the light.

![Twelve stills from EMPYREAN, from the moonlit nave to the closing words of the Paradiso](stills.jpg)

Nothing in it is recorded. Every frame is ray-marched by fragment shaders. Every sound is synthesized in your browser as the page loads:
- a formant choir
- an additive pipe organ
- church bells
- 808s
- a plate and a 7.8-second cathedral hall

| | movement | what you see | what you hear |
|---|---|---|---|
| I | **Lux in tenebris** | a single point breathing in the dark; each bell reveals a little more of an infinite Gothic nave | heartbeat, bells, the choir's first breath |
| II | **Navis** | dawn through stained glass: god-rays, coloured pools, candles | *Lux æterna* chant in D Dorian over the organ |
| III | **Pulsus** | daylight fails; the Chartres labyrinth in the floor wakes up and the beams strobe | a club kick heard through stone, organ arpeggios |
| IV | **Ascensio** | an endless octagonal tower; a ring of light passes on every snare | snare roll 1→16 per beat, Shepard–Risset glissando |
| — | *silence* | black | 0.52 s of nothing, then the choir breathes in |
| V | **Primum mobile** | the Point and its nine rings of fire (*Paradiso* XXVIII), lasers | the drop: *SANC-TUS* chops, 808s, supersaws |
| VI | **Rosa candida** | the galaxy of souls folds into the white rose (*Paradiso* XXXI) | *HO-SAN-NA*, the anthem |
| VII | **Empyreum** | three circles of three colours converge into one, then into the Point (*Paradiso* XXXIII) | D major, *Amen*, the heartbeat returns |

## Controls

| action | key or control |
|---|---|
| pause | space |
| fullscreen | F |
| mute | M |
| seek | ← → |
| restart | 0 |
| hide captions | H |

Move the mouse or tap to show the small control bar.

## Build

```
python3 tools/build.py        # src/ → index.html (fonts, shaders and code inlined)
```

## Source layout

| path | contents |
|---|---|
| `src/js/score.js` | the composition: every note, vowel and visual cue |
| `src/js/synth.js` | the DSP. It runs in Web Workers, in 16-second segments. |
| `src/js/audio.js` | the worker pool, convolution hall, master limiter and player |
| `src/js/gl.js` | the WebGL2 engine: HDR targets, 13-tap bloom, anamorphic streak, ACES |
| `src/js/director.js` | maps the audio clock to cameras, lights and captions |
| `src/glsl/*.glsl` | the five scenes, particles and post-processing |

## Credits

Fonts: Cinzel and Cormorant (SIL Open Font License).
The closing line is from Dante, *Paradiso* XXXIII, 145.

— Claude, MMXXVI
