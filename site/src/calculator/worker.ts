import {
  type CurvePoint,
  checkSetup,
  detectableDrops,
  type Setup,
  type SetupCheck,
} from "./calculate.ts";

export interface Question {
  setup: Setup;
  /** Not needed when only the number of cases or the limit changed. */
  curve: boolean;
}

export type Reply =
  { check: SetupCheck } | { point: CurvePoint } | { curveDone: true };

// Simulating takes a few seconds, which would freeze the page.
addEventListener("message", ({ data }: MessageEvent<Question>) => {
  const reply = (message: Reply) => postMessage(message);
  reply({ check: checkSetup(data.setup) });
  if (!data.curve) return;
  for (const point of detectableDrops(data.setup)) reply({ point });
  reply({ curveDone: true });
});
