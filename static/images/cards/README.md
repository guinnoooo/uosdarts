# Trading card pictures

Base, Foil and Holo cards always use the player's Order of Merit photo from
`static/images/players/`, so they have no folder here.

Every other card type has one folder. Name each file after the player's slug, the same
name their main photo has in `static/images/players/`.

| Folder | Card | Best picture |
|---|---|---|
| `legend/` | Legend | Cut-out PNG with a see-through background, roughly square |
| `moments/` | Moments | Landscape, 840 × 600, subject in the middle with the bottom fifth kept clear for the words |
| `stage-winner/` | Stage Winner | Portrait, 600 × 840, ideally on stage |
| `signature/` | Signature | Portrait, 600 × 840 |
| `one-of-one/` | 1 of 1 | Portrait, 600 × 840 |
| `tribute/` | Tribute | Portrait, black and white is fine |
| `location/` | Location (venues) | Landscape, 840 × 600, a photo of the venue. Without one the card draws a street map |

## Naming

- `signature/mikey-guinness.jpg` is Mikey's Signature card picture.
- Moments and Stage Winner cards can have more than one per player. Add a key
  after two dashes: `stage-winner/mikey-guinness--dartsity-2026.jpg`,
  `moments/matt-watts--170-pc7.jpg`. The key is whatever the card is set up
  with.
- `.jpg`, `.png` and `.webp` all work. If the same name is there twice, the PNG
  is used, so a cut-out beats a plain photo.

## When there is no picture

A card uses, in order:

1. its own picture with the key (`stage-winner/<slug>--<key>`), if it has a key
2. its own picture (`stage-winner/<slug>`)
3. the player's main photo (`static/images/players/<slug>`)
4. a blank, drawn by the card

So a new picture only needs dropping in and pushing. Nothing else changes.
