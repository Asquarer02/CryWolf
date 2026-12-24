/**
 * With 20 labels, a grader that agrees on every one is probably right at least
 * 84% of the time. With 10 that is only 72%.
 */
export const ENOUGH_LABELS = 20;

/** One answer to one question, from the grader and from a person. */
export interface Judgement {
  question: string;
  /** What the person said. True means yes. */
  label: boolean;
  graderSaid: boolean;
}

/** How often the grader agreed with one kind of label. */
export interface Agreement {
  agreed: number;
  labels: number;
  /**
   * The share agreed on, from 0 to 1, with its 95% interval. Missing when there
   * are fewer than `ENOUGH_LABELS`, so that nobody relies on it.
   */
  accuracy?: { share: number; low: number; high: number };
}

/**
 * Agreement on one question. Yes and no are kept apart, because an average
 * hides a grader that says yes to everything.
 */
export interface QuestionAgreement {
  question: string;
  yes: Agreement;
  no: Agreement;
}

/** Compares the grader with people, for each question in order of appearance. */
export function measureAgreement(judgements: Judgement[]): QuestionAgreement[] {
  const questions = [...new Set(judgements.map(({ question }) => question))];
  return questions.map((question) => {
    const agreementOn = (label: boolean) => {
      const labelled = judgements.filter(
        (j) => j.question === question && j.label === label,
      );
      const agreed = labelled.filter(
        ({ graderSaid }) => graderSaid === label,
      ).length;
      return {
        agreed,
        labels: labelled.length,
        ...(labelled.length >= ENOUGH_LABELS && {
          accuracy: withInterval(agreed, labelled.length),
        }),
      };
    };
    return { question, yes: agreementOn(true), no: agreementOn(false) };
  });
}

/**
 * Wilson's score interval. Unlike the simple one, it stays honest for small
 * groups and for shares near 0% and 100%.
 */
function withInterval(agreed: number, labels: number) {
  const share = agreed / labels;
  const z = 1.96;
  const spread = z ** 2 / labels;
  const middle = (share + spread / 2) / (1 + spread);
  const margin =
    Math.sqrt(spread * (share * (1 - share) + spread / 4)) / (1 + spread);
  return {
    share,
    low: Math.max(0, middle - margin),
    high: Math.min(1, middle + margin),
  };
}
