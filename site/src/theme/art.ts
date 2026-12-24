// Every drawing on the site, as SVG text. Colours come from tokens.css.

const WOOL = [
  [-40, -52, 19],
  [-27, -73, 19],
  [-3, -80, 20],
  [21, -74, 19],
  [36, -55, 18],
  [25, -36, 18],
  [2, -31, 19],
  [-23, -34, 19],
];

/** One test case, standing with its feet on 0,0. It faces right. */
function sheepShape(wool = "var(--fleece)"): string {
  const legs = [-32, -16, 9, 24]
    .map((x) => `<rect x="${x}" y="-28" width="9" height="28" rx="3"/>`)
    .join("");
  const curls = WOOL.map(
    ([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`,
  ).join("");
  return `<g fill="var(--ink)">${legs}</g>
<g fill="${wool}"><circle cx="-58" cy="-58" r="9"/><ellipse cx="-2" cy="-55" rx="38" ry="24"/>${curls}</g>
<g fill="var(--ink)"><ellipse cx="36" cy="-77" rx="13" ry="6" transform="rotate(-24 36 -77)"/><path d="M42 -88 Q58 -92 66 -78 L74 -58 Q76 -46 64 -45 Q50 -45 45 -60 Z"/></g>
<g fill="${wool}"><circle cx="45" cy="-89" r="9"/><circle cx="56" cy="-91" r="8"/><circle cx="58" cy="-73" r="3.6"/></g>`;
}

const at = (x: number, y: number, scale: number, shape: string, flip = false) =>
  `<g transform="translate(${x} ${y}) scale(${flip ? -scale : scale} ${scale})">${shape}</g>`;

const svg = (viewBox: string, content: string, more = "") =>
  `<svg viewBox="${viewBox}" aria-hidden="true" focusable="false" ${more}>${content}</svg>`;

export const sheep = (): string => svg("-70 -104 148 106", sheepShape());

/** For grids too full for sheep to move: a faded one failed. */
export const gridSheep = (passed: boolean): string =>
  svg(
    "-70 -104 148 106",
    sheepShape(passed ? undefined : "var(--fleece-faded)"),
  );

function markShape(eyes: string): string {
  const eye = (x: number, side: number) =>
    `<path transform="translate(${x} 104) scale(${side} 1)" fill="${eyes}" d="M-21 -13 Q2 -10 20 9 Q-2 18 -17 5 Z"/>`;
  return `<path fill="var(--ink)" d="M22 12 Q25 4 33 10 L74 45 H126 L167 10 Q175 4 178 12 L190 76 V132 Q190 164 158 164 H96 L62 194 Q54 200 54 190 V164 H42 Q10 164 10 132 V76 Z"/>${eye(66, 1)}${eye(134, -1)}`;
}

/** The logo's wolf: a comment bubble with ears. */
export const mark = (): string =>
  svg("8 4 184 196", markShape("var(--lantern)"));

export const bell = (): string =>
  svg(
    "-100 -20 180 190",
    `<g fill="var(--lantern)" transform="rotate(12)"><path d="M-9 0 h18 v14 h-18z M-62 128 Q-46 112 -44 72 Q-42 14 0 14 Q42 14 44 72 Q46 112 62 128 Z"/><rect x="-72" y="124" width="144" height="16" rx="8"/><circle cx="-8" cy="150" r="15"/></g>`,
  );

function fenceShape(width: number, sections: number): string {
  const height = 74;
  const rail = (y: number) =>
    `<rect y="${-height * y}" width="${width}" height="9"/>`;
  const posts = Array.from({ length: sections + 1 }, (_, n) => {
    const x = (width * n) / sections;
    return `<path d="M${x - 7} 0 v${-height} l7 -9 l7 9 v${height}z"/>`;
  }).join("");
  return `<g fill="var(--ink)">${rail(0.82)}${rail(0.42)}${posts}</g>`;
}

export const fence = (width: number, sections: number): string =>
  svg(`-8 -84 ${width + 16} 84`, fenceShape(width, sections));

const farHill = "M0 60 C22 8 40 78 58 64 S86 -6 100 40 V200 H0Z";
const nearHill = "M0 112 C30 82 55 122 100 88 V200 H0Z";

/** Two hills that stretch to any width. */
export const hills = (): string =>
  svg(
    "0 0 100 200",
    `<path fill="var(--meadow)" d="${farHill}"/><path fill="var(--pasture)" d="${nearHill}"/>`,
    'preserveAspectRatio="none"',
  );

const mist = [
  [165, 292, 240],
  [272, 338, 320],
  [145, 383, 270],
]
  .map(
    ([x, y, width]) =>
      `<rect x="${x}" y="${y}" width="${width}" height="31" rx="15" fill="var(--sky)" opacity=".85"/>`,
  )
  .join("");

const verdictScenes = {
  Worse:
    at(275, 5, 1.3, markShape("var(--howl)")) +
    at(240, 402, 0.8, sheepShape(), true),
  Better: [
    [265, 370],
    [385, 370],
    [505, 370],
    [322, 290],
    [442, 290],
    [380, 210],
  ]
    .map(([x = 0, y = 0]) => at(x, y, 0.8, sheepShape()))
    .join(""),
  "No meaningful drop":
    at(290, 355, 1.1, sheepShape()) + at(470, 387, 1.1, sheepShape(), true),
  "Not enough tests": at(360, 368, 1.5, sheepShape()) + mist,
  Incomplete:
    at(150, 370, 1.6, fenceShape(100, 1)) +
    at(455, 370, 1.6, fenceShape(100, 1)) +
    `<g transform="translate(332 352) rotate(26) scale(1.35)">${fenceShape(92, 1)}</g>`,
};

/** One picture for each verdict. */
export const verdictScene = (verdict: keyof typeof verdictScenes): string =>
  svg(
    "0 0 800 450",
    `<path fill="var(--meadow)" d="M0 265 C176 180 320 250 464 237 S688 165 800 215 V450 H0Z"/><path fill="var(--pasture)" d="M0 333 C240 295 440 343 800 299 V450 H0Z"/>${verdictScenes[verdict]}`,
  );
