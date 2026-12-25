# The look

Everything visual starts here, so a new style means changing this folder.

- `tokens.css` has every colour and both fonts. Nothing else in the site names a colour.
- `art.ts` has every drawing. The drawings take their colours from `tokens.css`.
- `base.css` styles plain HTML: text, links, buttons, tables and fields.
- `fonts/` has the font files and their licences (SIL Open Font License).

The score history page (`src/history/page.ts` in the main package) uses this folder too, so check it after a change.

`public/favicon.svg` and `public/social-card.png` are finished images with fixed colours, so replace those two by hand.
