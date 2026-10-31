# Prompt experiment: 64-native idle sheet

Question: can prompt wording alone make image_gen produce a sheet that shrinks cleanly to 64×64 frames?
The first set (`../raw/*-v1`) was drawn at about 8–12× detail and turned to noise when reduced.

Each variant is generated twice, because one call can differ a lot from the next. All variants draw the sword in the sheet.

| Variant | Exact pixel grid | 64px craft rules | Fixed 24-color palette | Reference image |
|---|---|---|---|---|
| p1 | yes | – | – | knight-ref-v1 |
| p2 | yes | yes | – | knight-ref-v1 |
| p3 | yes | yes | yes | knight-ref-v1 |
| p4 | yes | yes | yes | none |

Baseline: the v1 idle (`../raw/idle-body-v1`, detailed illustration style) as assembled by `../pipeline.py`.
Each file has its exact prompt in `*.prompt.txt` and its request record (references, seconds, Codex source) in `*.json`.
