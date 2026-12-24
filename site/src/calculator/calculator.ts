import {
  type CurvePoint,
  casesNeeded,
  type Setup,
  type SetupCheck,
  withPoint,
} from "./calculate.ts";
import {
  callsText,
  chartX,
  chartY,
  curvePath,
  defaultSetup,
  dropText,
  neededText,
  noticeText,
  percent,
  plural,
} from "./view.ts";
import type { Question, Reply } from "./worker.ts";

const find = <T extends Element = HTMLElement>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`The page has no ${selector}`);
  return element;
};

const form = find<HTMLFormElement>("form");
const answers = find(".answers");
const plot = find(".plot");
const tooltip = find("#tooltip");
const inputs = [
  ...form.querySelectorAll<HTMLInputElement>("input[type=number]"),
];

/** Finished curves, which only depend on the kind of prompt and the runs. */
const curves = new Map<string, CurvePoint[]>();
const curveKey = ({ prompt, runs }: Setup) => `${prompt} ${runs}`;

/** The curve on the chart now. */
let shown: CurvePoint[] = JSON.parse(form.dataset.curve ?? "[]");
curves.set(curveKey(defaultSetup), shown);
let worker: Worker | undefined;
let waiting: ReturnType<typeof setTimeout> | undefined;

form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("input", update);
// A browser can bring back what was typed before a reload.
if (JSON.stringify(readSetup()) !== JSON.stringify(defaultSetup)) update();

function update(): void {
  clearTimeout(waiting);
  worker?.terminate();
  // The answers on the page no longer match the form.
  answers.classList.add("stale");
  explainErrors();
  const setup = readSetup();
  if (!setup) return;
  // Wait for a pause in the typing.
  waiting = setTimeout(() => calculate(setup), 250);
}

function explainErrors(): void {
  for (const input of inputs) {
    const valid = input.validity.valid;
    input.setAttribute("aria-invalid", String(!valid));
    setText(
      `#${input.name}-error`,
      valid ? "" : `Enter a whole number from ${input.min} to ${input.max}.`,
    );
  }
}

/** Undefined if a field is wrong. */
function readSetup(): Setup | undefined {
  if (!form.checkValidity()) return undefined;
  const values = new FormData(form);
  return {
    prompt: values.get("prompt") === "steady" ? "steady" : "unsteady",
    cases: Number(values.get("cases")),
    runs: Number(values.get("runs")),
    biggestOkDrop: Number(values.get("biggestOkDrop")),
  };
}

function calculate(setup: Setup): void {
  const known = curves.get(curveKey(setup));
  const curve: CurvePoint[] = known ?? [];
  let own: CurvePoint = { cases: setup.cases, detectableDrop: null };
  const show = (done: boolean) => {
    // Until the curve gets that far, the setup's own point would leave a gap.
    const reached = done || setup.cases <= (curve.at(-1)?.cases ?? 0);
    showCurve(setup, reached ? withPoint(curve, own) : curve, done);
  };
  worker = new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
  });
  worker.addEventListener("message", ({ data }: MessageEvent<Reply>) => {
    if ("check" in data) {
      own = { ...own, detectableDrop: data.check.detectableDrop };
      showCheck(setup, data.check);
      show(known !== undefined);
      answers.classList.remove("stale");
    } else if ("point" in data) {
      curve.push(data.point);
      show(false);
    } else {
      curves.set(curveKey(setup), curve);
      show(true);
    }
  });
  worker.addEventListener("error", () => {
    answers.classList.add("stale");
    setText("#needed", "The calculator stopped. Reload the page to try again.");
  });
  worker.postMessage({ setup, curve: !known } satisfies Question);
}

function showCheck(setup: Setup, check: SetupCheck): void {
  setText("#notice", noticeText(setup, check.detectableDrop));
  setText("#calls", callsText(setup));
  find("#limit").style.top = `${chartY(setup.biggestOkDrop)}%`;
  const you = find("#you");
  you.hidden = check.detectableDrop === null;
  you.style.left = `${chartX(setup.cases)}%`;
  you.style.top = `${chartY(check.detectableDrop ?? 0)}%`;
  for (const [key, share] of Object.entries(check.unchanged)) {
    const row = find(`[data-outcome="${key}"]`);
    const bar = row.querySelector<HTMLElement>(".bar span");
    const value = row.querySelector("strong");
    if (bar) bar.style.width = `${100 * share}%`;
    if (value) value.textContent = percent(share);
  }
}

function showCurve(setup: Setup, curve: CurvePoint[], done: boolean): void {
  shown = curve;
  tooltip.hidden = true;
  find("#curve").setAttribute("d", curvePath(curve));
  setText("#curve-runs", plural(setup.runs, "run"));
  const needed = casesNeeded(curve, setup.biggestOkDrop);
  setText(
    "#needed",
    needed === null && !done
      ? "Working out how many cases you need…"
      : neededText(setup, needed),
  );
  find("#numbers").replaceChildren(
    ...curve.map((point) => {
      const row = document.createElement("tr");
      row.append(cell(`${point.cases}`), cell(dropText(point)));
      return row;
    }),
  );
}

/** Screen readers announce some of these again even if the text is the same. */
function setText(selector: string, text: string): void {
  const element = find(selector);
  if (element.textContent !== text) element.textContent = text;
}

function cell(text: string): HTMLTableCellElement {
  const element = document.createElement("td");
  element.textContent = text;
  return element;
}

plot.addEventListener("pointermove", (event) => {
  const { left, width } = plot.getBoundingClientRect();
  const pointer = (100 * (event.clientX - left)) / width;
  const distance = ({ cases }: CurvePoint) => Math.abs(chartX(cases) - pointer);
  const [nearest] = shown.toSorted((a, b) => distance(a) - distance(b));
  if (!nearest) return;
  const label = document.createElement("span");
  label.textContent = `${nearest.cases} cases: ${dropText(nearest).toLowerCase()}`;
  tooltip.replaceChildren(label);
  tooltip.style.left = `${chartX(nearest.cases)}%`;
  tooltip.hidden = false;
});
plot.addEventListener("pointerleave", () => {
  tooltip.hidden = true;
});
