# How CryWolf decides

CryWolf compares the old and new prompt one case at a time. A case's score is the share of its runs that passed, and its **change** is the new score minus the old one. The overall change is the average over cases. Running a case more often makes its score steadier, but it is still one case.

The code is in [`src/core/verdict.ts`](../src/core/verdict.ts).

## Is the change real?

Suppose the two prompts were equally good. Then a case that dropped could just as easily have risen, as if a coin had decided the direction.

So CryWolf flips the direction of the changes in every possible combination and counts how often the overall change comes out at least as large as the real one, up or down. If that is 5% of the time or less, chance is a poor explanation and the change is called **real**. This is a paired permutation test.

**Example.** Six cases all drop. There are 2^6 = 64 combinations, and only two are this extreme: all down and all up. That is 2 in 64, or 3%, so the drop is real. With five cases it is 2 in 32, or 6%. That is why **fewer than six cases can never show a real change**.

The 5% covers both directions, so an unchanged prompt is wrongly said to have dropped about 2.5% of the time at most.

**Both prompts need about the same number of runs per case.** Otherwise a change isn't equally likely to go either way. A few failed calls [do little harm](#how-many-answers-can-be-missing). But with 1 old run and 5 new ones, an unchanged prompt was said to have dropped 11% of the time.

With more than 13 cases there are too many combinations to list, so CryWolf uses 10,000 random ones. They are the same on every run, so the same results always give the same verdict.

## How big could the change be?

The 95% interval comes from the same idea. CryWolf takes every possible group of cases, averages each group, and drops the lowest and highest 2.5% of the averages.

It first adds one imaginary case to each side: one that broke completely for the low end, and one that was completely fixed for the high end. Without them, ten cases that all stayed the same would give an interval of exactly zero, as if ten cases could prove that nothing changed. If the change is real, the interval stops at zero instead of crossing it.

## The verdict

| Verdict                | When                                                                   | Check  |
| ---------------------- | ---------------------------------------------------------------------- | ------ |
| **Incomplete**         | Over 20% of either prompt's answers are missing or ungraded            | Warns  |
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

## How many answers can be missing?

**At most 20% of either prompt's answers.** With more missing, the verdict is Incomplete. Each prompt is counted on its own, because failures that mostly hit one prompt are the risky kind. An answer whose grading failed counts as missing here.

20% is a judgement, for two reasons:

- **Below it, chance failures do little harm.** We simulated an unchanged prompt that lost answers or gradings on one side only, with 20 and 50 cases. When 20% of the answers were lost, it was wrongly said to have dropped 1% to 2% of the time, the same as with none lost. When 30% of the gradings failed, which is about 20% of the answers, it was 3% with 3 runs and up to 5% with 1 run.
- **Above it, failures that aren't chance could decide the verdict.** If a provider keeps failing on the same few cases, or on one prompt's long answers, what is left no longer represents the whole. The limit lets a check survive a bad minute, but not a provider that is down.

**Failures that aren't chance can still mislead below 20%.** This takes a provider that fails on one prompt's good answers and not on the other's, which should be rare. When a quarter of the new prompt's good answers lost their grading, and none of the old prompt's did, an unchanged prompt was said to have dropped 4% to 9% of the time. If a check says Worse and the comment reports failed calls, run it again.

**A failed grading needs care**, because an answer that failed a code check never needs one. Leaving out ungraded answers would keep every failure and lose some passes, so an unchanged prompt would look worse. In one simulation, that raised false drops to 14%. Instead, an ungraded answer counts as the share of yes among the graded answers to its case. If the case has none, it counts as the share of yes among all the prompt's graded answers.

## Do saved answers still hold?

The old prompt's answers can come [from an earlier run](configuration.md#saved-answers). Providers sometimes change a model without saying so, and then the comparison would show the model's change instead of the prompt's. So each check runs five old cases once more. All the old answers are made again if either is true:

- **A model with another name answered** or graded. Providers often return an exact version name. The new prompt's answers count here too, so a comparison never mixes models.
- **The five passed more or less often than chance explains.** If nothing changed, any of a case's answers could as easily have come last. CryWolf works out how often that luck alone would give a result at least this uneven, and acts if it is 5% or less. More passes and fewer passes are tested separately, so together it can be up to 10%.

**Example.** With 3 runs, five cases passed every time, and now three of them fail. For one case, the only failure comes last in 1 of 4 orders. For three cases that is 1 in 64, or 1.6%, so the answers are made again. With two failures it is 1 in 16, or 6.3%, so they are kept.

That is acceptable because a false alarm only costs calls. In simulations with 3 runs, the old answers were made again this often:

| The model now        | Steady prompt | Unsteady prompt |
| -------------------- | ------------: | --------------: |
| Is unchanged         |          0.1% |            2.2% |
| Passes half as often |           45% |              9% |
| Fails every case     |          100% |             34% |

So this notices only large changes, and hardly any for an unsteady prompt, with 1 run, or when most of the reruns failed. The five new answers are never part of the verdict. They would make the two sides uneven, and those that raised an alarm are more extreme than usual.

**Reused answers also share their luck.** If the saved ones happened to come out well, every pull request compared with them looks a little worse. Each verdict on its own is as reliable as before, but several "Worse" in a row are weaker evidence than they seem.

## Has the model changed?

The [weekly check](configuration.md#checking-the-model-every-week) treats the saved answers as the old side and fresh answers to the same prompt as the new side. Then it asks whether [the change is real](#is-the-change-real), up or down.

- **It can raise a false alarm.** If nothing changed, it alerts at most about 5% of the time for each prompt. That is up to two or three alerts a year with one prompt, and more with several. An alert about a new model name has nothing to do with luck, but a provider that switches between several models, or sometimes leaves the name out, can cause one.
- **It can miss a change.** It uses every case and run, so it notices much more than five reruns do, but it has the same [blind spot](#what-could-it-miss) as any check. Its page states the smallest drop it could detect. With fewer than six cases it can only notice a new name.
- **The answers that raised an alert are not kept.** They were noticed because they were extreme, so pull requests compared with them would look too good or too bad. The run makes another set instead.

It can't tell whether the writing model or the grader changed, unless one of them has a new name.

## How many cases do you need?

It depends on how steady the prompt is, meaning how often the same case passes in one run and fails in another. **Start with at least 50 cases and 3 runs.** To notice a 10-point drop, a steady prompt needs about 100 cases and an unsteady one about 150.

The first three columns are the smallest detectable drop, in points. "None" means that even a complete collapse would probably be missed. The last column is how often an unchanged prompt gets a clear pass with a 10-point limit; otherwise it nearly always gets "Not enough tests".

**A steady prompt.** It passes about 90% of the time, and 70% of its cases always pass. This is an assumption, not a measurement.

| Cases | 1 run | 3 runs | 5 runs | Clear pass, 3 runs |
| ----: | ----: | -----: | -----: | -----------------: |
|    10 |    67 |     63 |     62 |                 0% |
|    20 |    39 |     35 |     34 |                 0% |
|    30 |    30 |     25 |     24 |                26% |
|    50 |    21 |     16 |     15 |                76% |
|   100 |    13 |     10 |      9 |                98% |
|   150 |    10 |      7 |      6 |                96% |
|   200 |     8 |      6 |      5 |                98% |

**An unsteady prompt.** Its cases behave like the ten in our [noise test](../lab/noise-test/note.md), which passed 45% of the time and nearly all flipped between runs.

| Cases | 1 run | 3 runs | 5 runs | Clear pass, 3 runs |
| ----: | ----: | -----: | -----: | -----------------: |
|    10 |  none |   none |     45 |                 0% |
|    20 |  none |     34 |     29 |                 3% |
|    30 |    45 |     26 |     22 |                11% |
|    50 |    32 |     20 |     16 |                31% |
|   100 |    21 |     13 |     10 |                67% |
|   150 |    17 |     10 |      8 |                87% |
|   200 |    14 |      9 |      7 |                92% |

- **With 50 cases, both kinds only show large drops**: 16 points for the steady prompt and 20 for the unsteady one. For the unsteady prompt, 20 points is almost half of everything it passes.
- **An unsteady prompt often gets "Not enough tests".** With 50 cases, an unchanged one gets a clear pass only 31% of the time.
- **More cases help more than more runs, but runs matter for an unsteady prompt.** Going from 3 to 5 runs takes it from 20 points to 16. For the steady prompt it changes little.
- **Ten cases are too few for either.**
- **Set the limit below the drop you want to block.** With a 10-point limit, a true drop of exactly 10 fails the check only about half the time, because the measured drop lands on either side of 10.

You don't have to know in advance which kind you have. Every result states the smallest drop it could detect, worked out from that prompt's own answers. If that is larger than you can accept, add cases first, then runs.

The unsteady figures rest on one prompt and ten cases, so treat them as a guide. `npm run detectable-drop` prints both tables, and the one about saved answers, in about two minutes.
