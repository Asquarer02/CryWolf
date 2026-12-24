# How CryWolf decides

CryWolf compares the old and new prompt one case at a time. A case's score is the share of its runs that passed, and its **change** is the new score minus the old one. The overall change is the average over cases. Running a case more often makes its score steadier, but it is still one case.

The code is in [`src/core/verdict.ts`](../src/core/verdict.ts).

## Is the change real?

Suppose the two prompts were equally good. Then a case that dropped could just as easily have risen, as if a coin had decided the direction.

So CryWolf flips the direction of the changes in every possible combination and counts how often the overall change comes out at least as large as the real one, up or down. If that is 5% of the time or less, chance is a poor explanation and the change is called **real**. This is a paired permutation test.

**Example.** Six cases all drop. There are 2^6 = 64 combinations, and only two are this extreme: all down and all up. That is 2 in 64, or 3%, so the drop is real. With five cases it is 2 in 32, or 6%. That is why **fewer than six cases can never show a real change**.

The 5% covers both directions, so an unchanged prompt is wrongly said to have dropped about 2.5% of the time at most.

**Both prompts need about the same number of runs per case.** Otherwise a change isn't equally likely to go either way. A few failed calls do little harm: with 20% of the old prompt's calls missing, false drops stayed at about 2.5%. But with 1 old run and 5 new ones, an unchanged prompt was said to have dropped 11% of the time.

With more than 13 cases there are too many combinations to list, so CryWolf uses 10,000 random ones. They are the same on every run, so the same results always give the same verdict.

## How big could the change be?

The 95% interval comes from the same idea. CryWolf takes every possible group of cases, averages each group, and drops the lowest and highest 2.5% of the averages.

It first adds one imaginary case to each side: one that broke completely for the low end, and one that was completely fixed for the high end. Without them, ten cases that all stayed the same would give an interval of exactly zero, as if ten cases could prove that nothing changed. If the change is real, the interval stops at zero instead of crossing it.

## The verdict

| Verdict                | When                                                                   | Check  |
| ---------------------- | ---------------------------------------------------------------------- | ------ |
| **Incomplete**         | Too many model calls failed                                            | Warns  |
| **Better**             | The change is real and is a gain                                       | Passes |
| **Worse**              | The change is real and is a drop at or over your limit                 | Fails  |
| **No meaningful drop** | The change is a real drop, but under your limit                        | Warns  |
| **No meaningful drop** | The change isn't real, and the interval's low end is inside your limit | Passes |
| **Not enough tests**   | Anything else: a drop as big as your limit is still possible           | Warns  |

With a limit of 0, an unchanged prompt nearly always gets "Not enough tests", because no number of cases can rule out a tiny drop.

## What could it miss?

CryWolf also reports the smallest drop it can detect: one it would call real about 80% of the time. It assumes the kind that is hardest to see, where a few cases break completely and the rest don't move. A drop spread evenly over all cases is caught sooner.

It is the larger of two numbers:

- **2.8 standard errors**, where a standard error is the typical size of a change caused by chance alone. This is the usual rule for an 80% chance of finding something at the 5% level, with a small correction for small test sets.
- **The drop when just enough cases break for at least six to do so**, because fewer than six are never enough.

Both use the results at hand, so the number is a little higher when the prompt really did get worse.

## How many cases do you need?

This table is for unchanged prompts that pass about 90% of the time, where most cases always pass and the rest vary. The first three columns are the smallest detectable drop, in points. The last is how often an unchanged prompt gets a clear pass with a 10-point limit; otherwise it nearly always gets "Not enough tests".

| Cases | 1 run | 3 runs | 5 runs | Clear pass, 3 runs |
| ----: | ----: | -----: | -----: | -----------------: |
|    10 |    69 |     62 |     61 |                 0% |
|    20 |    40 |     35 |     34 |                 0% |
|    30 |    30 |     25 |     24 |                26% |
|    50 |    21 |     16 |     16 |                76% |
|   100 |    13 |     10 |      9 |                98% |
|   200 |     8 |      6 |      5 |                97% |

- **More cases help much more than more runs.** Going from 3 to 5 runs changes little.
- **Ten cases only reveal a collapse.** With a 10-point limit, an unchanged prompt never got a clear pass.
- **Proposed minimum: 50 cases with 3 runs.** Most harmless changes then pass cleanly.
- **To notice a 10-point drop, use about 100 cases.** With a 10-point limit, a true drop of exactly 10 still fails the check only about half the time, because the measured drop lands on either side of 10. Otherwise it usually warns. Set the limit below the drop you want to block.

If every case is equally unsteady, the numbers are slightly worse: with 3 runs, 50 cases detect 18 points and give a clear pass 55% of the time.

These are simulations, not measurements of a real model. `npm run detectable-drop` prints both tables in about two minutes.
