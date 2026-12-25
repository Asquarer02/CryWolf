import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fence, hills, mark, sheep } from "../../site/src/theme/art.ts";
import {
  type Change,
  changeBetween,
  type Example,
  type FlippingCase,
  flippingCases,
  type PromptHistory,
  passRate,
  type Score,
} from "../core/history.ts";
import { withoutControls } from "../untrusted-text.ts";

/** More than this doesn't fit in the chart. The table has every score. */
const MOST_DRAWN = 40;
const MOST_CASES = 10;

/** A score that is drawn, with what changed since the one before it. */
interface Point {
  score: Score;
  rate: number;
  change: Change | undefined;
}

/**
 * One page with everything in it, so it opens without a server. It has no
 * scripts, and every text from outside goes through `escapeHtml`.
 */
export async function renderHistoryPage(
  prompts: PromptHistory[],
  /** The address of the repo. Its last two parts are its full name. */
  repoUrl: string,
  themeFolder: string,
): Promise<string> {
  const repo = repoUrl.split("/").slice(-2).join("/");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Score history of ${escapeHtml(repo)}</title>
<style>${await readTheme(themeFolder)}${STYLE}</style>
</head>
<body>
<header class="wrap">
<p class="home"><span class="mark">${mark()}</span>CryWolf</p>
<h1>Score history</h1>
<p class="lead">How the prompts of <a href="${escapeHtml(repoUrl)}">${escapeHtml(repo)}</a> scored on their test cases. Scores also move by luck, so a lower one alone doesn’t mean that a prompt got worse. The check on a pull request tests that.</p>
</header>
<main class="wrap">
${prompts.map((prompt) => renderPrompt(prompt, repoUrl)).join("\n")}
</main>
<footer aria-hidden="true"><div class="hills">${hills()}</div><div class="wrap"><div class="pen">${sheep()}${sheep()}${sheep()}<div class="fence">${fence(420, 4)}</div></div><div class="stray">${sheep()}</div></div></footer>
</body>
</html>
`;
}

/** The website's look, with its fonts inside. */
async function readTheme(folder: string): Promise<string> {
  const [tokens = "", base = ""] = await Promise.all(
    ["tokens.css", "base.css"].map((file) =>
      readFile(join(folder, file), "utf8"),
    ),
  );
  let css = tokens + base.replace(/@import .*\n/, "");
  for (const [link, path = ""] of tokens.matchAll(/url\("(.+?\.woff2)"\)/g)) {
    const font = await readFile(join(folder, path), "base64");
    css = css.replace(link, `url(data:font/woff2;base64,${font})`);
  }
  return css;
}

function renderPrompt(
  { prompt, scores, cases }: PromptHistory,
  repoUrl: string,
): string {
  const all: Point[] = scores.map((score, n) => {
    const before = scores[n - 1];
    return {
      score,
      rate: passRate(score),
      change: before && changeBetween(before, score),
    };
  });
  const drawn = all.slice(-MOST_DRAWN);
  const newest = all.at(-1);
  if (!newest) return "";
  const { graders, writers, at } = newest.score;
  const about = [
    `${cases.length} ${cases.length === 1 ? "case" : "cases"}`,
    `answers by ${nameList(writers)}`,
    ...(graders.length > 0 ? [`graded by ${nameList(graders)}`] : []),
  ];
  return `<section class="card">
<div class="top"><div><h2>${escapeHtml(prompt)}</h2>
<p>${about.join(" · ")}</p></div>
<p class="newest"><strong>${percent(newest.rate)}</strong> on ${day(at)}</p></div>
${renderChart(drawn)}
${renderKey(drawn, all.length)}
${renderModelChanges(drawn)}
${renderCases(
  flippingCases(
    cases,
    drawn.map(({ score }) => score),
  ),
  drawn,
)}
<details><summary>All scores</summary>${renderTable(all, repoUrl)}</details>
</section>`;
}

const WIDTH = 1000;
const HEIGHT = 330;
const PLOT = { left: 56, right: 910, top: 48, bottom: 286 };

function renderChart(points: Point[]): string {
  const step = (PLOT.right - PLOT.left) / Math.max(points.length, 2);
  const x = (n: number) => round(PLOT.left + step * (n + 0.5));
  const y = (rate: number) =>
    round(PLOT.bottom - ((PLOT.bottom - PLOT.top) * rate) / 100);

  const grid = [0, 25, 50, 75, 100].map(
    (rate) =>
      `<path class="grid" d="M${PLOT.left} ${y(rate)}H${PLOT.right}"/><text x="${PLOT.left - 10}" y="${y(rate) + 5}" text-anchor="end">${rate}%</text>`,
  );
  // Counted from the newest, so that one always has its date.
  const every = Math.ceil(points.length / 7);
  const dates = points.map(({ score }, n) =>
    (points.length - 1 - n) % every === 0
      ? `<text x="${x(n)}" y="${HEIGHT - 14}" text-anchor="middle">${day(score.at)}</text>`
      : "",
  );
  const line = points
    .map(
      ({ rate, change }, n) =>
        // Scores of other cases can't be compared, so no line joins them.
        `${n === 0 || change?.cases ? "M" : "L"}${x(n)} ${y(rate)}`,
    )
    .join("");
  const flags = modelChanges(points).map(({ index }, n) => {
    const at = round(x(index) - step / 2);
    return `<path class="pole" d="M${at} 34V${PLOT.bottom}"/><g class="flag"><rect x="${at - 13}" y="8" width="26" height="26"/><text x="${at}" y="27" text-anchor="middle">${n + 1}</text></g>`;
  });
  const dots = points.map(
    ({ rate, change }, n) =>
      `<circle class="dot${change?.prompt ? " new-prompt" : ""}" cx="${x(n)}" cy="${y(rate)}" r="6"/>`,
  );
  const tips = points.map(({ rate, score }, n) => {
    const width = 176;
    const left = Math.min(Math.max(x(n) - width / 2, 4), WIDTH - width - 4);
    const top = y(rate) > 110 ? y(rate) - 50 : y(rate) + 16;
    return `<g class="point"><rect class="area" x="${round(x(n) - step / 2)}" y="${PLOT.top - 12}" width="${round(step)}" height="${PLOT.bottom - PLOT.top + 24}"/><g class="tip"><rect x="${left}" y="${top}" width="${width}" height="34" rx="4"/><text x="${left + width / 2}" y="${top + 22}" text-anchor="middle">${percent(rate)} on ${day(score.at)}</text></g></g>`;
  });

  const rates = points.map(({ rate }) => rate);
  const last = points.length - 1;
  const newest = rates[last] ?? 0;
  const label = `${points.length} scores, from ${percent(Math.min(...rates))} to ${percent(Math.max(...rates))}. The newest is ${percent(newest)}. The table below has them all.`;
  return `<div class="chart" tabindex="0" role="region" aria-label="Chart"><svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${label}">
${grid.join("")}${dates.join("")}${flags.join("")}
<path class="line" d="${line}"/>${dots.join("")}
<text class="end" x="${x(last) + 16}" y="${y(newest) + 9}">${percent(newest)}</text>
${tips.join("")}
</svg></div>`;
}

/** Explains only the marks that are there. */
function renderKey(points: Point[], total: number): string {
  const has = (test: (change: Change) => unknown) =>
    points.some(({ change }) => change && test(change));
  const key = (drawing: string, text: string) =>
    `<li><svg viewBox="0 0 30 20" aria-hidden="true">${drawing}</svg>${text}</li>`;
  const items = [
    key('<circle class="mark-dot" cx="15" cy="10" r="6"/>', "One score"),
    ...(has((c) => c.prompt)
      ? [
          key(
            '<circle class="mark-dot hollow" cx="15" cy="10" r="6"/>',
            "The prompt changed",
          ),
        ]
      : []),
    ...(has((c) => c.writers ?? c.graders)
      ? [
          key(
            '<rect class="mark-flag" x="6" y="1" width="18" height="18"/>',
            "A model changed",
          ),
        ]
      : []),
    ...(has((c) => c.cases)
      ? [
          key(
            '<path class="line" d="M0 10h9M21 10h9"/>',
            "The cases changed, so don’t compare across the gap",
          ),
        ]
      : []),
  ];
  const cut =
    points.length < total
      ? `<p>This shows the newest ${points.length} of ${total} scores.</p>`
      : "";
  return `<ul class="key">${items.join("")}</ul>${cut}`;
}

/** The numbers of the flags in the chart are the places in this list. */
function modelChanges(points: Point[]) {
  return points.flatMap(({ score, change }, index) =>
    index > 0 && change && (change.writers || change.graders)
      ? [{ index, at: score.at, change }]
      : [],
  );
}

function renderModelChanges(points: Point[]): string {
  const items = modelChanges(points).map(
    ({ at, change }) =>
      `<li>${day(at)}: ${describeModels(change).join(" ")}</li>`,
  );
  return items.length > 0
    ? `<ol class="models" aria-label="Model changes">${items.join("")}</ol>`
    : "";
}

function describeModels({ writers, graders }: Change): string[] {
  const describe = (who: string, [before, after]: [string[], string[]]) =>
    `${who} changed from ${nameList(before)} to ${nameList(after)}.`;
  return [
    ...(writers ? [describe("The model that writes", writers)] : []),
    ...(graders ? [describe("The grader", graders)] : []),
  ];
}

function renderCases(flipping: FlippingCase[], points: Point[]): string {
  const title = "<h3>Cases that flip most often</h3>";
  if (flipping.length === 0) {
    return `${title}<p>None. In the scores shown, every case always gave the same result.</p>`;
  }
  const hidden = flipping.length - MOST_CASES;
  return `${title}
<p>A case that keeps changing its result makes every score less certain. Its checks may be too strict, its question unclear, or its input too hard for the model. Each bar is one score, oldest first, and shows how many runs passed.</p>
<ol class="cases">${flipping
    .slice(0, MOST_CASES)
    .map((each) => renderCase(each, points))
    .join(
      "",
    )}</ol>${hidden > 0 ? `<p>${hidden} more also changed or disagreed, but are not listed.</p>` : ""}`;
}

function renderCase(
  {
    case: { name, passed, failed },
    flips,
    unexplained,
    mixed,
    results,
  }: FlippingCase,
  points: Point[],
): string {
  const scoreCount = results.filter((result) => result !== undefined).length;
  const often = flips === 1 ? "once" : `${flips} times`;
  const cause =
    flips === unexplained
      ? ", always with the same prompt, models and settings"
      : unexplained > 0
        ? `, ${unexplained} of them with the same prompt, models and settings`
        : ", when the prompt, a model or the settings changed";
  const facts = [
    ...(flips > 0 ? [`Changed result ${often}${cause}.`] : []),
    ...(mixed > 0
      ? [`Its runs disagreed in ${mixed} of ${scoreCount} scores.`]
      : []),
  ];
  const bars = results.map((result, n) => {
    if (!result) return "<i></i>";
    const { passed: pass, runs } = result;
    const date = day(points[n]?.score.at ?? "");
    return `<i class="bar" title="${pass} of ${runs} runs passed on ${date}"><b style="height:${round((100 * pass) / runs)}%"></b></i>`;
  });
  return `<li class="case"><div class="about"><h4>${escapeHtml(name)}</h4><p>${facts.join(" ")}</p></div>
<div class="bars" aria-hidden="true">${bars.join("")}</div>
<details><summary>Show answers</summary>${renderExample("Newest answer that passed", passed)}${renderExample("Newest answer that failed", failed)}</details></li>`;
}

function renderExample(title: string, example: Example | undefined): string {
  if (!example) return "";
  const { text, problems, questions } = example;
  const why = [
    ...problems.map((problem) => `It ${escapeHtml(problem)}.`),
    ...questions.map(
      (question) => `The grader said no to: ${escapeHtml(question)}`,
    ),
  ];
  return `<p><strong>${title}.</strong> ${why.join(" ")}</p><pre>${escapeHtml(text)}</pre>`;
}

function renderTable(points: Point[], repoUrl: string): string {
  const rows = points.map(({ score, rate, change }) => {
    const changes = change
      ? [
          ...(change.prompt ? ["The prompt changed."] : []),
          ...describeModels(change),
          ...(change.settings ? ["The settings changed."] : []),
          ...(change.cases ? ["The cases changed."] : []),
        ]
      : [];
    const commit = escapeHtml(score.commit);
    return `<tr><td>${day(score.at)}, ${score.at.slice(11, 16)} UTC</td><td class="score">${percent(rate)}</td><td><a href="${escapeHtml(repoUrl)}/commit/${commit}">${commit.slice(0, 7)}</a></td><td>${changes.join(" ")}</td></tr>`;
  });
  return `<div class="table-scroll"><table><thead><tr><th>Date</th><th>Score</th><th>Commit</th><th>What changed</th></tr></thead><tbody>${rows.reverse().join("")}</tbody></table></div>`;
}

/** Already escaped. */
function nameList(models: string[]): string {
  return models.map((model) => `<code>${escapeHtml(model)}</code>`).join(", ");
}

const DAY = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "UTC",
});

function day(at: string): string {
  return DAY.format(new Date(at));
}

function percent(rate: number): string {
  return `${round(rate)}%`;
}

function round(value: number): number {
  return Number(value.toFixed(1));
}

function escapeHtml(text: string): string {
  return withoutControls(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const STYLE = `
header { padding-block: 1.5rem 3rem; }
.home { display: flex; align-items: center; gap: .6rem; margin-bottom: 2rem; font: 800 2rem/1 var(--font-head); }
.mark { width: 2.25rem; }
.lead { margin-top: 1.25rem; }
.card { min-width: 0; margin-bottom: 2rem; }
.card > * + * { margin-top: 1.25rem; }
.top { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 1rem 2rem; }
.top > div { flex: 1 1 24rem; min-width: 0; }
h2 { overflow-wrap: anywhere; }
h2 + p { margin-top: .6rem; }
code, pre { font: 500 .95em/1.45 ui-monospace, Consolas, monospace; overflow-wrap: anywhere; }
.newest { padding: .55rem 1rem .4rem; background: var(--lantern); font-weight: 700; }
.newest strong { margin-right: .2rem; font: 800 2.5rem/1 var(--font-head); }
.chart { overflow-x: auto; }
.chart svg { min-width: 46rem; }
.chart text { fill: var(--ink); font: 500 16px var(--font-body); }
.chart .end { font: 800 28px var(--font-head); }
.grid { stroke: var(--line); }
.line { fill: none; stroke: var(--ink); stroke-width: 2; stroke-linejoin: round; }
.dot, .mark-dot { fill: var(--ink); stroke: var(--fleece); stroke-width: 2; }
.new-prompt, .hollow { fill: var(--fleece); stroke: var(--ink); stroke-width: 3; }
.pole { stroke: var(--ink); stroke-width: 1.5; stroke-dasharray: 6 4; }
.flag rect, .mark-flag { fill: var(--lantern); }
.chart .flag text { font-weight: 700; }
.area { fill: transparent; }
.tip { visibility: hidden; pointer-events: none; }
.point:hover .tip { visibility: visible; }
.tip rect { fill: var(--ink); }
.chart .tip text { fill: var(--fleece); font-weight: 700; }
.key { display: flex; flex-wrap: wrap; gap: .25rem 1.75rem; padding: 0; list-style: none; }
.key li { display: flex; align-items: center; gap: .5rem; }
.key svg { flex: none; width: 1.9rem; }
.models { padding-left: 0; list-style: none; counter-reset: flag; }
.models li { max-width: none; display: flow-root; margin-bottom: .4rem; counter-increment: flag; }
.models li::before { content: counter(flag); float: left; min-width: 1.6rem; margin-right: .6rem; background: var(--lantern); font-weight: 700; line-height: 1.6rem; text-align: center; }
h3 { padding-top: 1.25rem; }
.cases { padding: 0; list-style: none; }
.case { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .5rem 2rem; max-width: none; padding-block: 1.1rem; border-top: 1px solid var(--line); }
h4 { margin: 0; font-size: 1.125rem; overflow-wrap: anywhere; }
.bars { display: flex; align-items: end; gap: 2px; height: 2.75rem; }
.bars i { width: 9px; height: 100%; }
.bars .bar { display: flex; align-items: end; background: var(--line); }
.bars b { width: 100%; background: var(--pasture); }
.case details { grid-column: 1 / -1; min-width: 0; }
summary { width: fit-content; font-weight: 700; cursor: pointer; }
details p { margin-top: .75rem; }
pre { margin: .4rem 0 0; padding: .75rem 1rem; background: color-mix(in srgb, var(--sky) 35%, var(--fleece)); white-space: pre-wrap; }
details .table-scroll { margin-top: .75rem; }
.score { font-weight: 700; }
footer { position: relative; margin-top: 3rem; }
.hills { position: absolute; inset: 0; overflow: hidden; }
.hills svg { width: 100%; height: 100%; }
footer .wrap { position: relative; display: flex; align-items: end; justify-content: space-between; height: 15rem; padding-bottom: 2.5rem; }
.pen { position: relative; display: flex; justify-content: space-evenly; width: 17rem; padding-bottom: .5rem; }
.pen > svg { width: 4.4rem; }
.fence { position: absolute; inset: auto 0 0; }
.stray { width: 4.4rem; }
@media (max-width: 44rem) { .case { grid-template-columns: minmax(0, 1fr); } }
`;
