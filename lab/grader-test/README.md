# Grader test

This is Part A of the experiment: does CryWolf's grader agree with people? The grader is Gemma 4 on Cloudflare. It answers three yes/no questions about each commit message, and we compare its answers with [the study's human ratings and our planted mistakes](../study-data/README.md).

**Gemma 4 with its thinking on passes one question of three.** It reliably spots invented claims like the ones we planted. It lets too many vague messages through, and it just missed the bar on "explains why". The main experiment uses it like this:

- **Avoids inventing things:** Gemma's answer.
- **Says what changed:** Gemma's answer, although it missed the bar. The project's owner chose this on 25 December 2026. The bar was missed on developer messages. The main experiment grades only AI messages, where Gemma caught 37 of 41 vague ones (90.2%) and accepted all 200 clear ones.
- **Explains why:** not used.

This is the latest final test, round 6, on 25 December 2026. Groups below 90% are in bold:

| Question                | Developer, "yes" | Developer, "no"      | AI, "yes"            | AI, "no" | Result     |
| ----------------------- | ---------------- | -------------------- | -------------------- | -------- | ---------- |
| Says what changed       | 99.1%            | **77.8%** (21 of 27) | 100%                 | 90.2%    | Missed     |
| Explains why            | 97.9%            | 94.9%                | **89.7%** (26 of 29) | 93.5%    | Missed     |
| Avoids inventing things | 98.1%            | 98.1%                | 95.0%                | 99.0%    | **Passed** |

[note.md](note.md) has every number, the wording and the comparison with the study's own graders. Two of those 16 reach 90% in all four developer groups: GPT-4 with examples and step-by-step thinking, and QwQ 32B with neither. So the bar can be reached.

## What we tried

| Grader                     |  Round | Lowest group of 20 or more, wording commits | Lowest group, final test | Neurons a grading |
| -------------------------- | -----: | ------------------------------------------: | -----------------------: | ----------------: |
| Gemma 4, thinking off      |      4 |                                       91.5% |                    82.8% |               7.8 |
| Qwen 3.8 27B, thinking off |      5 |                                       80.0% |                  not run |              37.9 |
| Gemma 4, thinking on       |      6 |                                       91.7% |                    77.8% |              36.5 |
| Llama 3.3 70B              | 7 to 9 |                         45.8%, 77.3%, 68.0% |                  not run |          21 to 23 |

The set-aside commits ruled out Qwen and Llama, but couldn't tell Gemma's two settings apart. They hold only 17 vague messages, too few to show the weakness that the final test found.

Llama was only tried on "says what changed", because the study's version of it did well there, with 95.3% and 96.3% for developer messages. Ours is a faster, compressed version, asked for a plain yes or no. With three different wordings, it rejected 5 to 13 of about 24 clear developer messages. So we didn't use the final test's commits a third time.

We also tried Gemma's answer together with a check in code that the message names something from the change, such as a function or file. That caught more vague messages but rejected many clear ones, so we left it out. On the 374 final-test messages rated for "says what changed":

| Judge               | Clear messages accepted | Vague messages caught | Mistakes |
| ------------------- | ----------------------: | --------------------: | -------: |
| Gemma               |              305 of 306 |              58 of 68 |       11 |
| Gemma and the check |              254 of 306 |              66 of 68 |       54 |

These counts come from a one-off script over round 6's saved answers. They used the final test's commits to choose between the two, so they are not an independent test of that choice.

Qwen with its thinking on used about 150 Neurons a grading in three test calls, too much for this project.

- **The final test's 300 commits were used twice.** Round 4 missed on all three questions, so we tried other graders. We chose between them on the 100 set-aside commits only, and committed that choice before the second final test. Still, a second try is a second chance to pass by luck, so the pass is a little less convincing than one from a first try. The question that passed did so by a clear margin.
- **Some of round 4's examples also appear in final-test messages.** Two of its examples of vague messages, "fix some stuff" and "update tests", are in three of them, and "for clarity" is in eleven. We picked them without looking at those messages. Round 6 uses others, and the command now refuses an example that appears in a final-test message.
- **Thinking makes some replies too long.** With room for 2,500 tokens, 2 of the 819 messages never got a readable grading. They only count for "explains why", not for the question that passed.

## Running it

You need `labelled.json` from [`npm run study-data`](../study-data/README.md) and the Cloudflare variables in [CONTRIBUTING.md](../../CONTRIBUTING.md). If the study data is in another folder, add `--folder <folder>`.

| Step                                         | Command                          | Gradings |
| -------------------------------------------- | -------------------------------- | -------- |
| Try the wording on the 100 set-aside commits | `npm run grader-test -- wording` | 266      |
| Run the final test on the other 300          | `npm run grader-test -- final`   | 819      |
| Rebuild every number, without any calls      | `npm run grader-test`            | 0        |

With Gemma's thinking on, that took about 11,600 and 29,800 Neurons. Cloudflare's free plan allows 10,000 a day, and its paid plan charges $0.011 for each 1,000 above that. Each start prints an estimate first, using the measured cost once there is one for the same settings.

- **Resuming:** each grading is saved as it arrives. The command stops when the daily quota is used up, or at the first call that still fails after retries. It also stops after 8 refusals in a row, or if the provider doesn't report what a call cost. Start it again to continue.
- **Limit:** one start stops at 9,000 Neurons. Change that with `--max-neurons <number>`, for example to try a few gradings first.
- **Speed:** four gradings run at once. `--calls-at-once <number>` changes that. With Gemma's thinking on, 10 worked, and Cloudflare refused 14.
- **Failed gradings:** if a reply can't be read, or the provider refuses one message, it is tried up to three times. Then it is left out of the counts, and the note says so. A question only passes if it would still pass with those messages counted as wrong.
- **One at a time:** two starts at once would overwrite each other's results.

## Improving the wording

The questions are in [`rounds.ts`](rounds.ts). To change or drop a question, or to change the grader, add a round that says what changed and why. The questions and grader of a round that has run can't be edited, so the note lists everything we tried. The final test always uses the last round. It only starts once that round has finished on the wording commits, with the same grading instructions.

A later round may run its own final test. The note then shows both, because repeated tries on the same commits make a pass less convincing.

## The rule

Fixed before the first real run: a question is good enough if the grader is right at least 90% of the time in all four groups, which are "yes" and "no" answers for developer and AI messages. Otherwise, the question or the grader is dropped or replaced.

This is strict for the smallest group. With 27 messages, three wrong answers already miss the bar, so read the intervals too.

## What is saved

`wording-<round>.json` and `final-<round>.json` hold the grader's yes/no answers with their cost, by message id. `note.md` is built from them. They never hold the study's messages, code changes or ratings, nor the text of a failed reply, which could quote them.

## The study's own graders

The note also scores 16 of the study's graders (four models with four prompts each) on the same developer messages. They are the ones that, like ours, answered both questions in one call. Their scores are downloaded into `study-graders/` in the study folder the first time they are needed.
