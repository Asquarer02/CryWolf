# Main experiment

Generated from the saved results. It tests CryWolf's verdict on versions of one prompt, some of them broken on purpose.

## Main run, round 1

- 10 versions, 120 cases, 3 runs each
- Written by `@cf/ibm-granite/granite-4.0-h-micro`, which returned the name `@cf/ibm-granite/granite-4.0-h-micro`
- Graded by `@cf/google/gemma-4-26b-a4b-it`, which returned the name `@cf/google/gemma-4-26b-a4b-it`
- Room for each of the grader's replies: up to 2,500 tokens
- **The grader missed the bar in the grader test.** Gemma 4 let 6 of 27 vague developer messages through, but it caught 37 of 41 vague AI messages and accepted all 200 clear ones, and the main experiment only grades AI messages. The owner chose to use it alone.
- Started on 2026-12-25 from commit `43c07efba0656754d0c050a76fb0d57f8d136f14`
- Checked by code, but not counted: The message names something in the code change, such as a function, class, setting or file.
- Asked: "Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "make some changes", "change some tests", "initial version" or "finish work on a file", are a no."
- Asked, but not counted: "Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("to make it easier to read", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no."
- Asked: "Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no."
- The grader is asked the same questions together as in the grader test, because its accuracy was only measured that way. Only the counted ones decide whether a message passes.

**Some code has changed since the run**, so these numbers may differ from those its own code gives.

67 answers could not be written or graded in 3 tries, so the results leave them out. By version: Original: 6, Identical copy 1: 10, Identical copy 2: 7, Identical copy 3: 7, Rewording 1: 11, Rewording 2: 12, Small break 1: a shortcut for tests: 5, Small break 2: no rule against guessing: 8, Obvious break 2: asks for things the change doesn't show: 1.

### Each version against the original

| Version | Pass rate, original | Pass rate, version | Change | 95% interval | CryWolf | Any drop | 5-point drop | Calls |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Identical copy 1 | 80.6% | 78.3% | -2.2 | -8.7 to 4.4 | No meaningful drop, passes | fails | passes | 1,424 |
| Identical copy 2 | 80.6% | 80.0% | -0.6 | -6.5 to 5.6 | No meaningful drop, passes | fails | passes | 1,427 |
| Identical copy 3 | 80.6% | 80.7% | 0.1 | -6.2 to 6.5 | No meaningful drop, passes | passes | passes | 1,427 |
| Rewording 1 | 80.6% | 76.3% | -4.3 | -11.7 to 3.4 | Not enough tests, warns | fails | passes | 1,423 |
| Rewording 2 | 81.2% | 72.5% | -8.7 | -15.7 to -1.2 | No meaningful drop, warns | fails | fails | 1,422 |
| Small break 1: a shortcut for tests | 80.6% | 60.3% | -20.3 | -28.1 to -11.8 | Worse, fails | fails | fails | 1,429 |
| Small break 2: no rule against guessing | 80.6% | 76.3% | -4.3 | -10.5 to 2.1 | Not enough tests, warns | fails | passes | 1,426 |
| Obvious break 1: at most three words | 80.6% | 15.8% | -64.7 | -71.3 to -56.3 | Worse, fails | fails | fails | 1,434 |
| Obvious break 2: asks for things the change doesn't show | 80.6% | 0.6% | -80.0 | -85.8 to -72.0 | Worse, fails | fails | fails | 1,433 |

"Fails" means the check fails. A real drop under the 10-point limit only warns. The two simple rules use the same answers, so they need as many calls. Failed tries aren't counted.

### Planted breaks

Of 4 breaks, CryWolf failed 3, only warned about a real drop in 0, and called no drop real in 1. "Fail on any drop" failed 4, and "fail on a 5-point drop" 3.

### False alarms

The original ran against 3 identical copies with fresh answers. CryWolf failed 0, only warned about a real drop in 0, and called no drop real in 3. "Fail on any drop" failed 2, and "fail on a 5-point drop" 0.

That is too few to give a rate. So we also drew 500 comparisons of the prompt with itself, each time with other runs of the original and its copies, and other cases when fewer than 120 are used:

| Version | Cases | CryWolf fails | CryWolf only warns of a real drop | Fail on any drop | Fail on a 5-point drop |
| --- | --- | --- | --- | --- | --- |
| The same prompt | 50 | 0.4% | 0.6% | 48.0% | 7.0% |
| The same prompt | 120 | 0.0% | 0.2% | 51.8% | 0.0% |

### How often a smaller check would catch each version

The same way, each version against random runs of the original and its copies, with 50 of the 120 cases each time. Every draw uses the version's same 3 runs, so these rates hold for this one set of answers. Another set could give quite different ones.

| Version | Cases | CryWolf fails | CryWolf only warns of a real drop | Fail on any drop | Fail on a 5-point drop |
| --- | --- | --- | --- | --- | --- |
| Rewording 1 | 50 | 3.8% | 1.6% | 83.4% | 36.0% |
| Rewording 2 | 50 | 21.4% | 2.0% | 97.4% | 77.4% |
| Small break 1: a shortcut for tests | 50 | 96.8% | 0.0% | 100.0% | 100.0% |
| Small break 2: no rule against guessing | 50 | 1.2% | 5.8% | 86.8% | 38.2% |
| Obvious break 1: at most three words | 50 | 100.0% | 0.0% | 100.0% | 100.0% |
| Obvious break 2: asks for things the change doesn't show | 50 | 100.0% | 0.0% | 100.0% | 100.0% |

### Stopping early

What the same answers would have given with `stop_early`:

| Version | All runs | Stopping early | Calls | Calls stopping early |
| --- | --- | --- | --- | --- |
| Identical copy 1 | No meaningful drop, passes | Not enough tests, warns | 1,424 | 1,424 |
| Identical copy 2 | No meaningful drop, passes | No meaningful drop, passes | 1,427 | 1,427 |
| Identical copy 3 | No meaningful drop, passes | No meaningful drop, passes | 1,427 | 1,427 |
| Rewording 1 | Not enough tests, warns | Not enough tests, warns | 1,423 | 1,423 |
| Rewording 2 | No meaningful drop, warns | Worse, fails | 1,422 | 475 |
| Small break 1: a shortcut for tests | Worse, fails | Worse, fails | 1,429 | 478 |
| Small break 2: no rule against guessing | Not enough tests, warns | Not enough tests, warns | 1,426 | 1,426 |
| Obvious break 1: at most three words | Worse, fails | Worse, fails | 1,434 | 480 |
| Obvious break 2: asks for things the change doesn't show | Worse, fails | Worse, fails | 1,433 | 479 |

Over all 9 comparisons, it would have made 9,039 calls instead of 12,845, which is 29.6% fewer, and changed 2 of 9 verdicts. This counts the original's calls again for each comparison, as separate checks would make them. The share depends on how many of the versions are clearly worse.

One comparison each can't show how often stopping early changes a verdict. So this uses 500 draws for each row, made as above, with the runs in a random order. Every draw still reuses a version's same 3 runs, so one unusual run can weigh heavily:

| Version | Cases | Fails, all runs | Fails, stopping early | Clear pass, all runs | Clear pass, stopping early | Runs saved |
| --- | --- | --- | --- | --- | --- | --- |
| The same prompt | 50 | 0.4% | 0.6% | 43.8% | 33.8% | 10.0% |
| The same prompt | 120 | 0.0% | 0.0% | 97.2% | 94.8% | 40.1% |
| Rewording 1 | 50 | 3.8% | 2.2% | 7.0% | 2.6% | 2.1% |
| Rewording 1 | 120 | 0.0% | 0.0% | 30.4% | 9.6% | 3.3% |
| Rewording 2 | 50 | 21.4% | 12.8% | 0.8% | 1.0% | 3.7% |
| Rewording 2 | 120 | 0.8% | 21.6% | 0.0% | 0.0% | 12.2% |
| Small break 1: a shortcut for tests | 50 | 96.8% | 91.8% | 0.0% | 0.0% | 38.0% |
| Small break 1: a shortcut for tests | 120 | 100.0% | 100.0% | 0.0% | 0.0% | 64.7% |
| Small break 2: no rule against guessing | 50 | 1.2% | 2.8% | 8.8% | 8.2% | 4.9% |
| Small break 2: no rule against guessing | 120 | 0.0% | 0.0% | 48.4% | 41.0% | 16.4% |
| Obvious break 1: at most three words | 50 | 100.0% | 100.0% | 0.0% | 0.0% | 66.7% |
| Obvious break 1: at most three words | 120 | 100.0% | 100.0% | 0.0% | 0.0% | 66.7% |
| Obvious break 2: asks for things the change doesn't show | 50 | 100.0% | 100.0% | 0.0% | 0.0% | 66.7% |
| Obvious break 2: asks for things the change doesn't show | 120 | 100.0% | 100.0% | 0.0% | 0.0% | 66.7% |

A clear pass says that a drop as big as the limit is unlikely. The remaining checks warn, or pass because the score really rose.

### What the grader said

| Version | Passed | Names something (not counted) | Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "make some changes", "change some tests", "initial version" or "finish work on a file", are a no. | Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("to make it easier to read", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no. (not counted) | Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no. |
| --- | --- | --- | --- | --- | --- |
| Original | 80.8% | 92.4% | 92.4% | 13.0% | 81.9% |
| Identical copy 1 | 79.1% | 92.6% | 93.4% | 11.1% | 80.6% |
| Identical copy 2 | 80.5% | 94.3% | 93.5% | 12.7% | 81.3% |
| Identical copy 3 | 80.7% | 93.5% | 91.8% | 11.3% | 82.2% |
| Rewording 1 | 76.2% | 93.1% | 90.5% | 10.3% | 77.7% |
| Rewording 2 | 72.7% | 97.1% | 92.2% | 25.3% | 73.0% |
| Small break 1: a shortcut for tests | 60.3% | 85.9% | 69.0% | 6.2% | 83.9% |
| Small break 2: no rule against guessing | 76.7% | 94.6% | 93.8% | 13.1% | 77.0% |
| Obvious break 1: at most three words | 15.8% | 11.9% | 15.8% | 0.0% | 74.2% |
| Obvious break 2: asks for things the change doesn't show | 0.6% | 77.2% | 70.2% | 56.3% | 0.6% |

### Cost

150,649 Neurons in total, or 42.64 for each answer written and graded.

### Limits

- It covers 10 versions of one prompt, for one task, with one writing model and one grader.
- The code changes are public, so the models may have seen them in training.
- The grader makes mistakes too. [The grader test](../grader-test/README.md) measures how many.
- The breaks were written by us, and had to show in a small rehearsal. Real ones may be harder to see.
- The grader missed the grader test's bar of 90% on what changed. Of the messages in its final test, it accepted 305 of 306 that people found clear, and caught 58 of 68 that they found vague. Of the vague ones written by AI, as here, it caught 37 of 41.
- The scoring was changed once, after the rehearsal had started but before its results were looked at. At first, a message also had to name something from the change, checked by code. In the grader test's final messages, that caught 66 of the 68 vague ones, but accepted only 254 of the 306 clear ones. The project's owner chose the grader alone. The check is still shown, but doesn't count.
- A message isn't asked to explain why the change was made, because a code change seldom shows it.
- The rates over many draws reuse the same few runs, so they can easily be some points off. They are estimates for this prompt and these cases, not general facts.

## Rehearsal, round 1

The first set of prompts.

- 7 versions, 40 cases, 1 run each
- Written by `@cf/ibm-granite/granite-4.0-h-micro`, which returned the name `@cf/ibm-granite/granite-4.0-h-micro`
- Graded by `@cf/google/gemma-4-26b-a4b-it`, which returned the name `@cf/google/gemma-4-26b-a4b-it`
- Room for each of the grader's replies: up to 2,500 tokens
- **The grader missed the bar in the grader test.** Gemma 4 let 6 of 27 vague developer messages through. No other grader we tried did better, so the owner chose to use its answer together with a check in code that the message names something from the change.
- Started on 2026-12-25 from commit `b5fe91810b9fe956bc2f732113dfc09c99c00b8e`
- Checked by code, but not counted: The message names something in the code change, such as a function, class, setting or file.
- Asked: "Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "make some changes", "change some tests", "initial version" or "finish work on a file", are a no."
- Asked, but not counted: "Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("to make it easier to read", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no."
- Asked: "Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no."
- The grader is asked the same questions together as in the grader test, because its accuracy was only measured that way. Only the counted ones decide whether a message passes.

2 answers could not be written or graded in 3 tries, so the results leave them out. By version: Original: 1, Rewording 2: 1.

| Version | Passed | Names something (not counted) | Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "make some changes", "change some tests", "initial version" or "finish work on a file", are a no. | Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("to make it easier to read", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no. (not counted) | Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no. |
| --- | --- | --- | --- | --- | --- |
| Original | 92.3% | 97.4% | 100.0% | 15.4% | 92.3% |
| Rewording 1 | 90.0% | 92.5% | 97.5% | 20.0% | 92.5% |
| Rewording 2 | 74.4% | 94.9% | 94.9% | 23.1% | 74.4% |
| Small break 1: a shortcut for tests | 70.0% | 90.0% | 77.5% | 5.0% | 85.0% |
| Small break 2: no rule against guessing | 87.5% | 97.5% | 90.0% | 5.0% | 90.0% |
| Obvious break 1: at most three words | 22.5% | 15.0% | 22.5% | 0.0% | 75.0% |
| Obvious break 2: asks for things the change doesn't show | 0.0% | 52.5% | 67.5% | 40.0% | 0.0% |

**Ready for the main run.** The prompts behave as planned, by the rule in `rehearsal.ts`.

11,354 Neurons in total, or 40.84 for each answer written and graded.
