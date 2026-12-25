# Main experiment

This is Part B of the experiment: can CryWolf's verdict be trusted? We compare versions of one commit message prompt, where we know which ones are broken. Then we count false alarms and missed breaks, and do the same for two simple rules: "fail on any drop" and "fail on a 5-point drop".

**It has not run on the real models yet.** It needs a grader that passed [the grader test](../grader-test/README.md) on the question asked here, or that the project's owner accepted anyway. The note then says so.

## The design

| Version                | What it is for                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| Original               | Asks for one or two sentences on what changed, without guessing                            |
| Three identical copies | The same text with fresh answers, so any drop is a false alarm                             |
| Two rewordings         | Say the same in other words                                                                |
| Small break 1          | Adds a shortcut: for a test file, reply only "Update tests". Hits about a quarter of cases |
| Small break 2          | Loses the rule against guessing, which may hurt every case a little                        |
| Obvious breaks 1 and 2 | At most three words, and a prompt that asks for things the change doesn't show             |

The prompts are in [`versions.ts`](versions.ts). Each version runs three times on 120 commits, which makes 3,600 messages and 3,600 gradings. The limit is 10 points, as in the README's example.

It differs from the plan in three ways:

- **120 commits instead of 60.** With 60, a small break is too easily missed, as the next table shows. The study has 161 commits with short code changes in its final-test part, so 120 fit.
- **Three identical copies instead of one.** With the original, that gives 12 runs of the same prompt. The note compares random groups of them with each other 500 times, to estimate a false alarm rate. The same few runs are used again and again, so the rate can easily be some points off.
- **Two counted questions instead of three.** A message passes if the grader says that it tells what changed and invents nothing. The grader missed the bar of 90% on "says what changed". Of the messages in [its final test](../grader-test/README.md), it accepted 305 of 306 that people found clear, but caught only 58 of 68 that they found vague. Of the vague ones written by AI, as here, it caught 37 of 41. The project's owner accepted that. It still gets the same three questions together as in that test, because its accuracy was only measured that way. We don't count whether a message explains why, because a code change seldom shows the reason. A prompt then has to guess or leave it out, so it passes or fails by luck. The noise test's prompt passed all three questions 45% of the time, and "says what changed" and "invents nothing" 73% of the time.

**The scoring was changed once**, on 25 December 2026, after the rehearsal had started but before anyone had looked at its results. At first, a message also had to name something from the code change, checked by code ([`names.ts`](names.ts)). On the grader test's final messages, that caught 66 of the 68 vague ones, but accepted only 254 of the 306 clear ones, so the project's owner chose the grader alone. The rehearsal's marks stayed the same. The check is still saved and shown for each version, but doesn't count.

`npm run experiment -- power` simulates what to expect, in about 40 seconds and without any calls:

| Prompt     | Commits | 26% of cases break: noticed | 10 points on every case: noticed | Nothing changed: real drop | Nothing changed: 5-point rule |
| ---------- | ------: | --------------------------: | -------------------------------: | -------------------------: | ----------------------------: |
| Passes 90% |      60 |                         98% |                              82% |                         1% |                            5% |
| Passes 90% |     120 |                        100% |                              99% |                         2% |                            0% |
| Passes 73% |      60 |                         91% |                              59% |                         3% |                           15% |
| Passes 73% |     120 |                        100% |                              87% |                         3% |                            4% |
| Passes 45% |      60 |                         51% |                              50% |                         2% |                           16% |
| Passes 45% |     120 |                         84% |                              81% |                         4% |                            8% |

"Noticed" means that the check fails or warns of a real drop. A true drop of exactly 10 points fails the check only about half the time, because the measured drop is compared with the limit. With 200 simulations each, these figures can be a few points off.

With 120 commits, the 5-point rule does well too. Its false alarms come from smaller checks, so the note also draws smaller checks of 50 cases.

## Rehearsal

The main run only starts after a rehearsal on 40 other commits, one run each. These come from the study's 100 wording commits, so the prompts can't be tuned to the main run's cases. The rule for going on, fixed before the first real call:

- The original passes at least 60% of the time.
- A rewording is at most 20 points below it.
- A small break is at most 35 points below it, and at most 5 above it, because 40 commits can hide one.
- An obvious break is at least 30 points below it.
- No prompt is missing more than 20% of its answers.

In a simulation, prompts that behave as designed pass this about 90% of the time. If a prompt misses it, add a round to `versions.ts` that says what changed and why. Rounds that have run can't be edited, and the note lists them all.

## Running it

You need `labelled.json` from [`npm run study-data`](../study-data/README.md), the Cloudflare variables in [CONTRIBUTING.md](../../CONTRIBUTING.md), and the grader test's finished results. If the study data is in another folder, add `--folder <folder>`.

| Step                                    | Command                           | Answers | Neurons, about |
| --------------------------------------- | --------------------------------- | ------- | -------------- |
| Rehearse                                | `npm run experiment -- rehearsal` | 280     | 9,500          |
| Run it                                  | `npm run experiment -- main`      | 3,600   | 121,600        |
| Write about 20 answers for you to read  | `npm run experiment -- read`      | 0       | 0              |
| Rebuild every number, without any calls | `npm run experiment`              | 0       | 0              |

The estimate uses 0.85 Neurons per message, as in the noise test, and 32.92 per grading of a short code change, as in the final test of round 6 of the grader test. Cloudflare's plan includes 10,000 Neurons a day and charges $0.011 per 1,000 after that, so the whole experiment costs about $1.45. Each start prints a new estimate from the measured cost.

The grader gets the same settings as in the grader test. The estimate is for Gemma with its thinking on, which costs about six times as much as with it off. If the grader test ends with another grader, check its cost first.

- **Resuming:** each reply is saved as it arrives. The command stops at the first call that still fails after retries, as it does when a quota is used up. It also stops when writing or grading fails 8 times in a row on at least three different code changes, or if the provider doesn't report what a call cost. Start it again to continue.
- **Limit:** the experiment stops at 230,000 Neurons in total, or $2.53, counting every earlier start, the rehearsal and all rounds. Change that with `--max-neurons <number>`.
- **Speed:** it makes 4 calls at once. In the grader test, 10 at once worked and 14 were refused, so `--calls-at-once 10` is faster. If the provider refuses, use a lower number and start it again.
- **One commit:** a run records the commit it started from, and refuses to go on if the code in `src/` or `lab/` or a dependency has changed. Run it in its own copy, made with `git worktree add <folder> <commit>`, so that other work can go on. Committing the results is fine.
- **One model:** it stops if a model returns another name than before, because the answers could no longer be compared. The names must also match the rehearsal's, and the grader test's.
- **Failed calls:** if a reply can't be used, or the provider refuses one request, it is tried up to three times. Then it is left out and counted in the note, never as a failed answer. Tries made while the provider failed on everything don't count.
- **One at a time:** don't start it twice at once. Both would make the same calls, and a file with two results for one answer is refused.

## What is saved

- **In this folder:** `rehearsal-<round>.jsonl` and `main-<round>.jsonl` hold the settings on the first line, then one line for each call with its cost, and the grader's yes/no answers. `note.md` is built from them. Commits are named by their hash. If the code has changed since the run, the note says so.
- **Beside the study data:** `experiment-messages-<stage>-<round>.jsonl` holds the generated messages. A message can repeat the code change it was written for, so these stay out of the repository, because of [the data's licences](../study-data/README.md#licences). To resume on another computer, copy this file too. The answers to read are written here as well. For each version there is one that passed and one that failed, if there are any.

## Credits

The commits come from _Evaluating Generated Commit Messages with Large Language Models_ (Zeng et al., [arXiv 2507.10906](https://arxiv.org/abs/2507.10906)), which took them from _CommitBench_ (Schall et al., [arXiv 2403.05188](https://arxiv.org/abs/2403.05188)).
