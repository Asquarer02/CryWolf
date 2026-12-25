# Grader test

This is Part A of the experiment: does CryWolf's grader agree with people? The grader is Gemma 4 on Cloudflare. It answers three yes/no questions about each commit message, and we compare its answers with [the study's human ratings and our planted mistakes](../study-data/README.md).

**Gemma 4 narrowly missed the bar.** It ran on 25 December 2026, and each of the three questions had at least one group below 90%. What happens next is not decided yet.

| Question                | Developer, "yes" | Developer, "no"        | AI, "yes"            | AI, "no"             |
| ----------------------- | ---------------- | ---------------------- | -------------------- | -------------------- |
| Says what changed       | 94.3%            | **85.2%** (23 of 27)   | 99.5%                | **87.8%** (36 of 41) |
| Explains why            | 95.7%            | **89.9%** (124 of 138) | **82.8%** (24 of 29) | 93.5%                |
| Avoids inventing things | 96.2%            | **87.7%** (93 of 106)  | 96.0%                | 98.0%                |

The 95% interval of every group in bold includes 90%, so the test can't tell whether Gemma's true rate is above or below the bar. [note.md](note.md) has every number, the wording and the comparison with the study's own graders.

**Thinking is turned off.** With it on, Gemma used about 41 Neurons a grading and sometimes ran out of room to answer. That is from seven gradings, too few to say whether thinking makes it more accurate. With it off, the final test cost 7.76.

## Running it

You need `labelled.json` from [`npm run study-data`](../study-data/README.md) and the Cloudflare variables in [CONTRIBUTING.md](../../CONTRIBUTING.md). If the study data is in another folder, add `--folder <folder>`.

| Step                                         | Command                          | Gradings |
| -------------------------------------------- | -------------------------------- | -------- |
| Try the wording on the 100 set-aside commits | `npm run grader-test -- wording` | 266      |
| Run the final test on the other 300          | `npm run grader-test -- final`   | 819      |
| Rebuild every number, without any calls      | `npm run grader-test`            | 0        |

At about 8 Neurons each, that is 2,100 and 6,600 of Cloudflare's 10,000 free Neurons a day. Each start prints an estimate first, using the measured cost once there is one.

- **Resuming:** each grading is saved as it arrives. The command stops when the daily quota is used up, or at the first call that still fails after retries. It also stops after 8 refusals in a row, or if the provider doesn't report what a call cost. Start it again to continue.
- **Limit:** one start stops at 9,000 Neurons. Change that with `--max-neurons <number>`, for example to try a few gradings first.
- **Failed gradings:** if a reply can't be read, or the provider refuses one message, it is tried up to three times. Then it is left out of the counts, and the note says so. A question only passes if it would still pass with those messages counted as wrong.
- **One at a time:** two starts at once would overwrite each other's results.

## Improving the wording

The questions are in [`rounds.ts`](rounds.ts). To change or drop a question, or to change the grader, add a round that says what changed and why. The questions and grader of a round that has run can't be edited, so the note lists everything we tried. The final test always uses the last round. It only starts once that round has finished on the wording commits, with the same grading instructions.

If Gemma 4 misses the bar, Qwen 3.8 27B is next, at about 84 Neurons a grading. That is about 69,000 for its final test, a week of the free quota.

A later round may run its own final test. The note then shows both, because repeated tries on the same commits make a pass less convincing.

## The rule

Fixed before the first real run: a question is good enough if the grader is right at least 90% of the time in all four groups, which are "yes" and "no" answers for developer and AI messages. Otherwise, the question or the grader is dropped or replaced.

This is strict for the smallest group. With 27 messages, three wrong answers already miss the bar, so read the intervals too.

## What is saved

`wording-<round>.json` and `final-<round>.json` hold the grader's yes/no answers with their cost, by message id. `note.md` is built from them. They never hold the study's messages, code changes or ratings, nor the text of a failed reply, which could quote them.

## The study's own graders

The note also scores 16 of the study's graders (four models with four prompts each) on the same developer messages. They are the ones that, like ours, answered both questions in one call. Their scores are downloaded into `study-graders/` in the study folder the first time they are needed.
