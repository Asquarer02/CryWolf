# Grader test

This is Part A of the experiment: does CryWolf's grader agree with people? The grader is Gemma 4 on Cloudflare. It answers three yes/no questions about each commit message, and we compare its answers with [the study's human ratings and our planted mistakes](../study-data/README.md).

**It has not run on the real model yet.**

## Running it

You need `labelled.json` from [`npm run study-data`](../study-data/README.md) and the Cloudflare variables in [CONTRIBUTING.md](../../CONTRIBUTING.md). If the study data is in another folder, add `--folder <folder>`.

| Step                                         | Command                          | Gradings |
| -------------------------------------------- | -------------------------------- | -------- |
| Try the wording on the 100 set-aside commits | `npm run grader-test -- wording` | 266      |
| Run the final test on the other 300          | `npm run grader-test -- final`   | 819      |
| Rebuild every number, without any calls      | `npm run grader-test`            | 0        |

At about 8 Neurons each, a guess from a few test calls, that is 2,100 and 6,600 of Cloudflare's 10,000 free Neurons a day. Each start prints an estimate first, using the measured cost once there is one.

- **Resuming:** each grading is saved as it arrives. The command stops when the daily quota is used up, or at the first call that still fails after retries. Start it again to continue.
- **Limit:** one start stops at 9,000 Neurons. Change that with `--max-neurons <number>`, for example to try a few gradings first.
- **Unreadable replies** are asked for again, up to three times. After that the message is left out of the counts, and the note says how many were.

## Improving the wording

The questions are in [`rounds.ts`](rounds.ts). To change them, or the grader, add a round that says what changed and why. A round that has run can't be edited, so the note lists everything we tried. The final test always uses the last round, and only starts once that round has finished on the wording commits.

If a final test misses the bar, a later round may run its own. The note then shows both, because repeated tries on the same commits make a pass less convincing.

## The rule

Fixed before the first real run: a question is good enough if the grader is right at least 90% of the time in all four groups, which are "yes" and "no" answers for developer and AI messages. Otherwise, the question or the grader is dropped or replaced.

This is strict for the smallest group. With 27 messages, three wrong answers already miss the bar, so read the intervals too.

## What is saved

`wording-<round>.json` and `final-<round>.json` hold the grader's yes/no answers with their cost, by message id. `note.md` is built from them. They never hold the study's messages, code changes or ratings, nor the text of an unreadable reply, which could quote them.

## The study's own graders

The note also scores 16 of the study's graders (four models with four prompts each) on the same developer messages. They are the ones that, like ours, answered both questions in one call. Their scores are downloaded into `study-graders/` in the study folder the first time they are needed.
