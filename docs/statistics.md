# How CryWolf decides

CryWolf compares the old and new prompt one case at a time. A case's score is the share of its runs that passed, and its **change** is the new score minus the old one. The overall change is the average over cases. Running a case more often makes its score steadier, but it is still one case.

The code is in [`src/core/verdict.ts`](../src/core/verdict.ts).

## Is the change real?

Suppose the two prompts were equally good. Then a case that dropped could just as easily have risen, as if a coin had decided the direction.

So CryWolf flips the direction of the changes in every possible combination and counts how often the overall change comes out at least as large as the real one, up or down. If that is 5% of the time or less, chance is a poor explanation and the change is called **real**. This is a paired permutation test. A check that can [stop early](#stopping-early) needs stronger evidence than 5%.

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

## Stopping early

With `stop_early: true` and 3 runs, CryWolf looks at the results after 1, 2 and 3 runs, and stops as soon as the check clearly passes or fails. It is off by default. With more runs it still looks only three times: after a third of the runs, after two thirds (both rounded up) and at the end. The code is in [`src/core/early-stopping.ts`](../src/core/early-stopping.ts).

Looking three times gives chance three tries. To make up for that, each look needs stronger evidence:

- **Real change:** a look calls a change real only if chance explains it 5% ÷ 3 = 1.67% of the time or less. Over all three looks, a false alarm is then no more likely than with one look at 5%.
- **Interval:** each look uses a wider interval, so that all three together are right 95% of the time. A clear pass is therefore as trustworthy as with one look.
- **Smallest detectable drop:** it grows, because the 2.8 standard errors above become 3.2, and at least seven cases must change the same way, not six.

With `runs: 2` there are two looks at 2.5% each, which takes 3.1 standard errors and seven cases. With `runs: 1` the setting does nothing.

**A result that would only warn never stops the check.** More runs could still settle "Not enough tests", or take a small real drop over your limit. "Incomplete" is judged on the runs made so far, so a check that loses many answers in its first run carries on.

These simulations compare always using 3 runs with stopping early, for a 10-point limit. The "steady" and "unsteady" prompts are [described below](#how-many-cases-do-you-need). A true drop is made by breaking some cases completely. The percentages show how often each way gives the right verdict, and can be off by about 7 points.

**A steady prompt**

| Cases | True drop | Right verdict | All 3 runs | Stopping early | Calls saved |
| ----: | --------: | ------------- | ---------: | -------------: | ----------: |
|    50 |         0 | Clear pass    |        70% |            69% |         27% |
|    50 |         5 | Not Worse     |        88% |            91% |          8% |
|    50 |        10 | Worse         |        48% |            36% |         15% |
|    50 |        20 | Worse         |        94% |            83% |         42% |
|    50 |        40 | Worse         |       100% |           100% |         67% |
|   100 |         0 | Clear pass    |        97% |            98% |         52% |
|   100 |         5 | Not Worse     |        96% |            91% |         15% |
|   100 |        10 | Worse         |        55% |            68% |         37% |
|   100 |        20 | Worse         |       100% |           100% |         65% |
|   100 |        40 | Worse         |       100% |           100% |         67% |

**An unsteady prompt**

| Cases | True drop | Right verdict | All 3 runs | Stopping early | Calls saved |
| ----: | --------: | ------------- | ---------: | -------------: | ----------: |
|    50 |         0 | Clear pass    |        29% |            16% |          5% |
|    50 |         5 | Not Worse     |        90% |            95% |          3% |
|    50 |        10 | Worse         |        30% |            19% |          7% |
|    50 |        20 | Worse         |        89% |            82% |         34% |
|    50 |        40 | Worse         |       100% |           100% |         67% |
|   100 |         0 | Clear pass    |        67% |            60% |         18% |
|   100 |         5 | Not Worse     |        90% |            87% |          8% |
|   100 |        10 | Worse         |        50% |            50% |         17% |
|   100 |        20 | Worse         |       100% |            99% |         56% |
|   100 |        40 | Worse         |       100% |           100% |         67% |

- **Big drops need about a third of the calls**, and are still caught.
- **It saves little when the result is unclear**, which is common with 50 cases or an unsteady prompt.
- **With 50 cases it gives a clear answer less often.** A 20-point drop in a steady prompt is caught 83% of the time instead of 94%, and most of the rest get "Not enough tests". With 100 cases, drops of 20 points or more are caught as often as before.
- **A real drop near your limit can be called Worse more often.** After one run the measured drop is rough, so it can land over the limit by luck. For a steady prompt with 100 cases, a true 5-point drop fails the check 9% of the time instead of 4%. The rule for real changes only protects a prompt that didn't get worse at all.

`npm run early-stopping` prints both tables in about three minutes.

**On real answers** it looked much the same. In [our main experiment](../lab/experiment/README.md), stopping early would have made 30% fewer calls over nine comparisons, four of them with a clearly worse prompt, and changed two of the nine verdicts. The risk near the limit showed up there too. One rewording scored 8.7 points lower, just under the 10-point limit. In random comparisons with 120 cases, it failed the check about 22% of the time instead of 1%. All of those reuse the same three runs, so take that as an example, not as a rate to expect.

## Has the model changed?

The [weekly check](configuration.md#checking-the-model-every-week) treats the saved answers as the old side and fresh answers to the same prompt as the new side. Then it asks whether [the change is real](#is-the-change-real), up or down.

- **It can raise a false alarm.** If nothing changed, it alerts at most about 5% of the time for each prompt. That is up to two or three alerts a year with one prompt, and more with several. An alert about a new model name has nothing to do with luck, but a provider that switches between several models, or sometimes leaves the name out, can cause one.
- **Cases without a graded answer are left out.** A pull request check counts them as the [average of all cases](#how-many-answers-can-be-missing). That is less than a case that always passed, so here a few failed gradings would move many cases a little the same way and look like a real change.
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
