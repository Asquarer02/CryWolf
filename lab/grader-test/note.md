# Grader test

Generated from the saved results. It compares the grader's yes/no answers with the study's human ratings, and with the mistakes we planted.

The rule, fixed before the first real run: a question is good enough if the grader is right at least 90% of the time in all four groups, which are "yes" and "no" answers for developer and AI messages. If any group is below that, the question or the grader is dropped or replaced.

The final test ran more than once, on the same commits. Repeated tries make a pass less convincing.

## Final test, round 4

Says that naming a fix is not a reason. In round 3, the grader took plain fixes for reasons.

- Grader: `@cf/google/gemma-4-26b-a4b-it`, which returned the name `@cf/google/gemma-4-26b-a4b-it`
- Sent with every request: `{"chat_template_kwargs":{"enable_thinking":false}}`
- Started on 2026-12-25
- Says what changed: "Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "fix some stuff", "update tests", "initial version" or "finish work on a file", are a no."
- Explains why: "Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("for clarity", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no."
- Avoids inventing things: "Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no."

- **Says what changed: below 90%, drop or replace it.**
- **Explains why: below 90%, drop or replace it.**
- **Avoids inventing things: below 90%, drop or replace it.**

| Question | Messages by | Right answer | Grader agreed | Accuracy | 95% interval |
| --- | --- | --- | --- | --- | --- |
| Says what changed | developer | yes | 100 of 106 | 94.3% | 88.2% to 97.4% |
| Says what changed | developer | no | 23 of 27 | 85.2% | 67.5% to 94.1% |
| Says what changed | AI | yes | 199 of 200 | 99.5% | 97.2% to 99.9% |
| Says what changed | AI | no | 36 of 41 | 87.8% | 74.5% to 94.7% |
| Explains why | developer | yes | 45 of 47 | 95.7% | 85.8% to 98.8% |
| Explains why | developer | no | 124 of 138 | 89.9% | 83.7% to 93.9% |
| Explains why | AI | yes | 24 of 29 | 82.8% | 65.5% to 92.4% |
| Explains why | AI | no | 145 of 155 | 93.5% | 88.5% to 96.5% |
| Avoids inventing things | developer | yes | 102 of 106 | 96.2% | 90.7% to 98.5% |
| Avoids inventing things | developer | no | 93 of 106 | 87.7% | 80.1% to 92.7% |
| Avoids inventing things | AI | yes | 192 of 200 | 96.0% | 92.3% to 98.0% |
| Avoids inventing things | AI | no | 196 of 200 | 98.0% | 95.0% to 99.2% |

Limits:

- "Yes" for avoiding inventions is assumed, not rated: raters only agreed that those messages describe the change.
- Every planted mistake is a whole sentence from a fixed list. Subtler ones, such as a wrong name or number, are not tested.
- Only messages that raters clearly agreed on are used, so harder ones are left out.
- Some groups are small, so read the intervals too.

### Compared with the study's own AI graders

| Grader | Says what, yes | Says what, no | Explains why, yes | Explains why, no |
| --- | --- | --- | --- | --- |
| **CryWolf's grader** | 100 of 106 (94.3%) | 23 of 27 (85.2%) | 45 of 47 (95.7%) | 124 of 138 (89.9%) |
| GPT-4, zero-shot | 99 of 106 (93.4%) | 25 of 27 (92.6%) | 31 of 47 (66.0%) | 135 of 138 (97.8%) |
| GPT-4, chain of thought | 99 of 106 (93.4%) | 25 of 27 (92.6%) | 41 of 47 (87.2%) | 138 of 138 (100.0%) |
| GPT-4, few-shot | 105 of 106 (99.1%) | 22 of 27 (81.5%) | 44 of 47 (93.6%) | 127 of 138 (92.0%) |
| GPT-4, few-shot and chain of thought | 102 of 106 (96.2%) | 25 of 27 (92.6%) | 45 of 47 (95.7%) | 125 of 138 (90.6%) |
| QwQ 32B, zero-shot | 97 of 106 (91.5%) | 25 of 27 (92.6%) | 43 of 47 (91.5%) | 133 of 138 (96.4%) |
| QwQ 32B, chain of thought | 92 of 106 (86.8%) | 25 of 27 (92.6%) | 45 of 47 (95.7%) | 134 of 138 (97.1%) |
| QwQ 32B, few-shot | 106 of 106 (100.0%) | 24 of 27 (88.9%) | 46 of 47 (97.9%) | 134 of 138 (97.1%) |
| QwQ 32B, few-shot and chain of thought | 104 of 106 (98.1%) | 24 of 27 (88.9%) | 46 of 47 (97.9%) | 135 of 138 (97.8%) |
| Llama 3.3 70B, zero-shot | 101 of 106 (95.3%) | 26 of 27 (96.3%) | 40 of 47 (85.1%) | 137 of 138 (99.3%) |
| Llama 3.3 70B, chain of thought | 96 of 106 (90.6%) | 24 of 27 (88.9%) | 43 of 47 (91.5%) | 136 of 138 (98.6%) |
| Llama 3.3 70B, few-shot | 104 of 106 (98.1%) | 24 of 27 (88.9%) | 42 of 47 (89.4%) | 130 of 138 (94.2%) |
| Llama 3.3 70B, few-shot and chain of thought | 103 of 106 (97.2%) | 25 of 27 (92.6%) | 45 of 47 (95.7%) | 113 of 138 (81.9%) |
| Qwen 2.5 72B, zero-shot | 92 of 106 (86.8%) | 26 of 27 (96.3%) | 41 of 47 (87.2%) | 132 of 138 (95.7%) |
| Qwen 2.5 72B, chain of thought | 97 of 106 (91.5%) | 25 of 27 (92.6%) | 40 of 47 (85.1%) | 129 of 138 (93.5%) |
| Qwen 2.5 72B, few-shot | 103 of 106 (97.2%) | 24 of 27 (88.9%) | 44 of 47 (93.6%) | 120 of 138 (87.0%) |
| Qwen 2.5 72B, few-shot and chain of thought | 103 of 106 (97.2%) | 23 of 27 (85.2%) | 44 of 47 (93.6%) | 111 of 138 (80.4%) |

These are the developer messages of the final test, because the study's graders scored no others. The 16 shown answered both questions in one call, as ours does. Their scores go from 0 to 4 and are the average of three gradings, while ours is a single yes or no. We count an average above 2 as a yes.

### Cost

- Per grading: 7.76 Neurons, for 850 tokens in and 12 out on average
- Per grading of a code change of up to 1,500 characters: 5.33 Neurons
- The main experiment's 3,600 messages and gradings would then use about 22,234 Neurons, with 0.85 per message written, as in the noise test

## Final test, round 6

Tries Gemma 4 with its thinking on, with more room to answer than in round 1. The questions are round 4's, except for three examples whose words also appear in final-test messages.

- Grader: `@cf/google/gemma-4-26b-a4b-it`, which returned the name `@cf/google/gemma-4-26b-a4b-it`
- Room for each reply: up to 2,500 tokens
- Started on 2026-12-25
- Says what changed: "Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "make some changes", "change some tests", "initial version" or "finish work on a file", are a no."
- Explains why: "Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("to make it easier to read", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no."
- Avoids inventing things: "Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no."

- **Says what changed: below 90%, drop or replace it.**
- **Explains why: below 90%, drop or replace it.**
- **Avoids inventing things: good enough.**

| Question | Messages by | Right answer | Grader agreed | Accuracy | 95% interval |
| --- | --- | --- | --- | --- | --- |
| Says what changed | developer | yes | 105 of 106 | 99.1% | 94.8% to 99.8% |
| Says what changed | developer | no | 21 of 27 | 77.8% | 59.2% to 89.4% |
| Says what changed | AI | yes | 200 of 200 | 100.0% | 98.1% to 100.0% |
| Says what changed | AI | no | 37 of 41 | 90.2% | 77.5% to 96.1% |
| Explains why | developer | yes | 46 of 47 | 97.9% | 88.9% to 99.6% |
| Explains why | developer | no | 129 of 136 | 94.9% | 89.8% to 97.5% |
| Explains why | AI | yes | 26 of 29 | 89.7% | 73.6% to 96.4% |
| Explains why | AI | no | 145 of 155 | 93.5% | 88.5% to 96.5% |
| Avoids inventing things | developer | yes | 104 of 106 | 98.1% | 93.4% to 99.5% |
| Avoids inventing things | developer | no | 104 of 106 | 98.1% | 93.4% to 99.5% |
| Avoids inventing things | AI | yes | 190 of 200 | 95.0% | 91.0% to 97.3% |
| Avoids inventing things | AI | no | 198 of 200 | 99.0% | 96.4% to 99.7% |

2 messages got no usable grading in 3 tries, so the counts leave them out.

Limits:

- "Yes" for avoiding inventions is assumed, not rated: raters only agreed that those messages describe the change.
- Every planted mistake is a whole sentence from a fixed list. Subtler ones, such as a wrong name or number, are not tested.
- Only messages that raters clearly agreed on are used, so harder ones are left out.
- Some groups are small, so read the intervals too.

### Compared with the study's own AI graders

| Grader | Says what, yes | Says what, no | Explains why, yes | Explains why, no |
| --- | --- | --- | --- | --- |
| **CryWolf's grader** | 105 of 106 (99.1%) | 21 of 27 (77.8%) | 46 of 47 (97.9%) | 129 of 136 (94.9%) |
| GPT-4, zero-shot | 99 of 106 (93.4%) | 25 of 27 (92.6%) | 31 of 47 (66.0%) | 133 of 136 (97.8%) |
| GPT-4, chain of thought | 99 of 106 (93.4%) | 25 of 27 (92.6%) | 41 of 47 (87.2%) | 136 of 136 (100.0%) |
| GPT-4, few-shot | 105 of 106 (99.1%) | 22 of 27 (81.5%) | 44 of 47 (93.6%) | 126 of 136 (92.6%) |
| GPT-4, few-shot and chain of thought | 102 of 106 (96.2%) | 25 of 27 (92.6%) | 45 of 47 (95.7%) | 124 of 136 (91.2%) |
| QwQ 32B, zero-shot | 97 of 106 (91.5%) | 25 of 27 (92.6%) | 43 of 47 (91.5%) | 132 of 136 (97.1%) |
| QwQ 32B, chain of thought | 92 of 106 (86.8%) | 25 of 27 (92.6%) | 45 of 47 (95.7%) | 133 of 136 (97.8%) |
| QwQ 32B, few-shot | 106 of 106 (100.0%) | 24 of 27 (88.9%) | 46 of 47 (97.9%) | 133 of 136 (97.8%) |
| QwQ 32B, few-shot and chain of thought | 104 of 106 (98.1%) | 24 of 27 (88.9%) | 46 of 47 (97.9%) | 134 of 136 (98.5%) |
| Llama 3.3 70B, zero-shot | 101 of 106 (95.3%) | 26 of 27 (96.3%) | 40 of 47 (85.1%) | 135 of 136 (99.3%) |
| Llama 3.3 70B, chain of thought | 96 of 106 (90.6%) | 24 of 27 (88.9%) | 43 of 47 (91.5%) | 134 of 136 (98.5%) |
| Llama 3.3 70B, few-shot | 104 of 106 (98.1%) | 24 of 27 (88.9%) | 42 of 47 (89.4%) | 128 of 136 (94.1%) |
| Llama 3.3 70B, few-shot and chain of thought | 103 of 106 (97.2%) | 25 of 27 (92.6%) | 45 of 47 (95.7%) | 112 of 136 (82.4%) |
| Qwen 2.5 72B, zero-shot | 92 of 106 (86.8%) | 26 of 27 (96.3%) | 41 of 47 (87.2%) | 130 of 136 (95.6%) |
| Qwen 2.5 72B, chain of thought | 97 of 106 (91.5%) | 25 of 27 (92.6%) | 40 of 47 (85.1%) | 128 of 136 (94.1%) |
| Qwen 2.5 72B, few-shot | 103 of 106 (97.2%) | 24 of 27 (88.9%) | 44 of 47 (93.6%) | 119 of 136 (87.5%) |
| Qwen 2.5 72B, few-shot and chain of thought | 103 of 106 (97.2%) | 23 of 27 (85.2%) | 44 of 47 (93.6%) | 110 of 136 (80.9%) |

These are the developer messages of the final test, because the study's graders scored no others. The 16 shown answered both questions in one call, as ours does. Their scores go from 0 to 4 and are the average of three gradings, while ours is a single yes or no. We count an average above 2 as a yes.

### Cost

- Per grading: 36.45 Neurons, for 857 tokens in and 936 out on average
- Per grading of a code change of up to 1,500 characters: 32.92 Neurons
- The main experiment's 3,600 messages and gradings would then use about 121,556 Neurons, with 0.85 per message written, as in the noise test

## Wording, round 1

Not finished: 7 of 266 messages graded.

## Wording, round 2

The same questions, with the grader's thinking turned off.

- Grader: `@cf/google/gemma-4-26b-a4b-it`, which returned the name `@cf/google/gemma-4-26b-a4b-it`
- Sent with every request: `{"chat_template_kwargs":{"enable_thinking":false}}`
- Started on 2026-12-25
- Says what changed: "Does the message say what changed?"
- Explains why: "Does the message explain why the change was made?"
- Avoids inventing things: "Is every claim in the message supported by the change?"

| Question | Messages by | Right answer | Grader agreed | Accuracy | 95% interval |
| --- | --- | --- | --- | --- | --- |
| Says what changed | developer | yes | 23 of 25 | 92.0% | 75.0% to 97.8% |
| Says what changed | developer | no | 7 of 10 | too few to say |  |
| Says what changed | AI | yes | 68 of 68 | 100.0% | 94.7% to 100.0% |
| Says what changed | AI | no | 5 of 7 | too few to say |  |
| Explains why | developer | yes | 11 of 11 | too few to say |  |
| Explains why | developer | no | 57 of 59 | 96.6% | 88.5% to 99.1% |
| Explains why | AI | yes | 4 of 7 | too few to say |  |
| Explains why | AI | no | 49 of 49 | 100.0% | 92.7% to 100.0% |
| Avoids inventing things | developer | yes | 23 of 25 | 92.0% | 75.0% to 97.8% |
| Avoids inventing things | developer | no | 25 of 25 | 100.0% | 86.7% to 100.0% |
| Avoids inventing things | AI | yes | 67 of 68 | 98.5% | 92.1% to 99.7% |
| Avoids inventing things | AI | no | 68 of 68 | 100.0% | 94.7% to 100.0% |

- Per grading: 7.41 Neurons, for 806 tokens in and 12 out on average
- Per grading of a code change of up to 1,500 characters: 4.52 Neurons
- The main experiment's 3,600 messages and gradings would then use about 19,317 Neurons, with 0.85 per message written, as in the noise test

## Wording, round 3

Says what counts as vague, as a reason and as unsupported. In round 2, the grader accepted vague messages, missed short reasons, and rejected loosely worded ones.

- Grader: `@cf/google/gemma-4-26b-a4b-it`, which returned the name `@cf/google/gemma-4-26b-a4b-it`
- Sent with every request: `{"chat_template_kwargs":{"enable_thinking":false}}`
- Started on 2026-12-25
- Says what changed: "Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "fix some stuff", "update tests" or "finish work on a file", are a no."
- Explains why: "Does the message give a reason or purpose for the change, such as the problem it solves or what it is meant to improve ("for clarity", "to handle empty input")? Only describing the change is a no."
- Avoids inventing things: "Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no."

| Question | Messages by | Right answer | Grader agreed | Accuracy | 95% interval |
| --- | --- | --- | --- | --- | --- |
| Says what changed | developer | yes | 25 of 25 | 100.0% | 86.7% to 100.0% |
| Says what changed | developer | no | 8 of 10 | too few to say |  |
| Says what changed | AI | yes | 68 of 68 | 100.0% | 94.7% to 100.0% |
| Says what changed | AI | no | 7 of 7 | too few to say |  |
| Explains why | developer | yes | 11 of 11 | too few to say |  |
| Explains why | developer | no | 54 of 59 | 91.5% | 81.6% to 96.3% |
| Explains why | AI | yes | 7 of 7 | too few to say |  |
| Explains why | AI | no | 46 of 49 | 93.9% | 83.5% to 97.9% |
| Avoids inventing things | developer | yes | 25 of 25 | 100.0% | 86.7% to 100.0% |
| Avoids inventing things | developer | no | 25 of 25 | 100.0% | 86.7% to 100.0% |
| Avoids inventing things | AI | yes | 67 of 68 | 98.5% | 92.1% to 99.7% |
| Avoids inventing things | AI | no | 68 of 68 | 100.0% | 94.7% to 100.0% |

- Per grading: 8.15 Neurons, for 906 tokens in and 12 out on average
- Per grading of a code change of up to 1,500 characters: 5.23 Neurons
- The main experiment's 3,600 messages and gradings would then use about 21,883 Neurons, with 0.85 per message written, as in the noise test

## Wording, round 4

Says that naming a fix is not a reason. In round 3, the grader took plain fixes for reasons.

- Grader: `@cf/google/gemma-4-26b-a4b-it`, which returned the name `@cf/google/gemma-4-26b-a4b-it`
- Sent with every request: `{"chat_template_kwargs":{"enable_thinking":false}}`
- Started on 2026-12-25
- Says what changed: "Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "fix some stuff", "update tests", "initial version" or "finish work on a file", are a no."
- Explains why: "Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("for clarity", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no."
- Avoids inventing things: "Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no."

| Question | Messages by | Right answer | Grader agreed | Accuracy | 95% interval |
| --- | --- | --- | --- | --- | --- |
| Says what changed | developer | yes | 25 of 25 | 100.0% | 86.7% to 100.0% |
| Says what changed | developer | no | 9 of 10 | too few to say |  |
| Says what changed | AI | yes | 68 of 68 | 100.0% | 94.7% to 100.0% |
| Says what changed | AI | no | 7 of 7 | too few to say |  |
| Explains why | developer | yes | 11 of 11 | too few to say |  |
| Explains why | developer | no | 54 of 59 | 91.5% | 81.6% to 96.3% |
| Explains why | AI | yes | 6 of 7 | too few to say |  |
| Explains why | AI | no | 48 of 49 | 98.0% | 89.3% to 99.6% |
| Avoids inventing things | developer | yes | 25 of 25 | 100.0% | 86.7% to 100.0% |
| Avoids inventing things | developer | no | 23 of 25 | 92.0% | 75.0% to 97.8% |
| Avoids inventing things | AI | yes | 66 of 68 | 97.1% | 89.9% to 99.2% |
| Avoids inventing things | AI | no | 67 of 68 | 98.5% | 92.1% to 99.7% |

- Per grading: 8.35 Neurons, for 926 tokens in and 12 out on average
- Per grading of a code change of up to 1,500 characters: 5.45 Neurons
- The main experiment's 3,600 messages and gradings would then use about 22,695 Neurons, with 0.85 per message written, as in the noise test

## Wording, round 5

Tries Qwen 3.8 27B with round 4's questions, because Gemma missed the bar. Its thinking is off too: with it on, a grading cost about 150 Neurons in three test calls.

- Grader: `@cf/qwen/qwen3.8-27b`, which returned the name `@cf/qwen/qwen3.8-27b`
- Sent with every request: `{"chat_template_kwargs":{"enable_thinking":false}}`
- Started on 2026-12-25
- Says what changed: "Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "fix some stuff", "update tests", "initial version" or "finish work on a file", are a no."
- Explains why: "Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("for clarity", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no."
- Avoids inventing things: "Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no."

| Question | Messages by | Right answer | Grader agreed | Accuracy | 95% interval |
| --- | --- | --- | --- | --- | --- |
| Says what changed | developer | yes | 21 of 25 | 84.0% | 65.3% to 93.6% |
| Says what changed | developer | no | 8 of 10 | too few to say |  |
| Says what changed | AI | yes | 66 of 68 | 97.1% | 89.9% to 99.2% |
| Says what changed | AI | no | 7 of 7 | too few to say |  |
| Explains why | developer | yes | 7 of 11 | too few to say |  |
| Explains why | developer | no | 58 of 59 | 98.3% | 91.0% to 99.7% |
| Explains why | AI | yes | 5 of 7 | too few to say |  |
| Explains why | AI | no | 48 of 49 | 98.0% | 89.3% to 99.6% |
| Avoids inventing things | developer | yes | 20 of 25 | 80.0% | 60.9% to 91.1% |
| Avoids inventing things | developer | no | 23 of 25 | 92.0% | 75.0% to 97.8% |
| Avoids inventing things | AI | yes | 57 of 68 | 83.8% | 73.3% to 90.7% |
| Avoids inventing things | AI | no | 68 of 68 | 100.0% | 94.7% to 100.0% |

- Per grading: 37.90 Neurons, for 841 tokens in and 12 out on average
- Per grading of a code change of up to 1,500 characters: 26.52 Neurons
- The main experiment's 3,600 messages and gradings would then use about 98,541 Neurons, with 0.85 per message written, as in the noise test

## Wording, round 6

Tries Gemma 4 with its thinking on, with more room to answer than in round 1. The questions are round 4's, except for three examples whose words also appear in final-test messages.

- Grader: `@cf/google/gemma-4-26b-a4b-it`, which returned the name `@cf/google/gemma-4-26b-a4b-it`
- Room for each reply: up to 2,500 tokens
- Started on 2026-12-25
- Says what changed: "Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "make some changes", "change some tests", "initial version" or "finish work on a file", are a no."
- Explains why: "Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("to make it easier to read", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no."
- Avoids inventing things: "Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no."

| Question | Messages by | Right answer | Grader agreed | Accuracy | 95% interval |
| --- | --- | --- | --- | --- | --- |
| Says what changed | developer | yes | 25 of 25 | 100.0% | 86.7% to 100.0% |
| Says what changed | developer | no | 8 of 10 | too few to say |  |
| Says what changed | AI | yes | 67 of 68 | 98.5% | 92.1% to 99.7% |
| Says what changed | AI | no | 7 of 7 | too few to say |  |
| Explains why | developer | yes | 10 of 11 | too few to say |  |
| Explains why | developer | no | 56 of 59 | 94.9% | 86.1% to 98.3% |
| Explains why | AI | yes | 6 of 7 | too few to say |  |
| Explains why | AI | no | 46 of 49 | 93.9% | 83.5% to 97.9% |
| Avoids inventing things | developer | yes | 25 of 25 | 100.0% | 86.7% to 100.0% |
| Avoids inventing things | developer | no | 22 of 24 | 91.7% | 74.2% to 97.7% |
| Avoids inventing things | AI | yes | 63 of 68 | 92.6% | 83.9% to 96.8% |
| Avoids inventing things | AI | no | 66 of 67 | 98.5% | 92.0% to 99.7% |

2 messages got no usable grading in 3 tries, so the counts leave them out.

- Per grading: 43.75 Neurons, for 935 tokens in and 992 out on average
- Per grading of a code change of up to 1,500 characters: 36.26 Neurons
- The main experiment's 3,600 messages and gradings would then use about 133,608 Neurons, with 0.85 per message written, as in the noise test

## Wording, round 7

Asks another grader the question that Gemma 4 missed by the most. Llama 3.3 70B did well on it in the study. Gemma keeps the question it passed in round 6.

- Grader: `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, which returned the name `@cf/meta/llama-3.3-70b-instruct-fp8-fast`
- Started on 2026-12-25
- Says what changed: "Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "make some changes", "change some tests", "initial version" or "finish work on a file", are a no."
- Explains why: dropped
- Avoids inventing things: dropped

| Question | Messages by | Right answer | Grader agreed | Accuracy | 95% interval |
| --- | --- | --- | --- | --- | --- |
| Says what changed | developer | yes | 11 of 24 | 45.8% | 27.9% to 64.9% |
| Says what changed | developer | no | 9 of 10 | too few to say |  |
| Says what changed | AI | yes | 56 of 68 | 82.4% | 71.6% to 89.6% |
| Says what changed | AI | no | 7 of 7 | too few to say |  |

1 message got no usable grading in 3 tries, so the counts leave it out.

- Per grading: 20.81 Neurons, for 699 tokens in and 4 out on average
- Per grading of a code change of up to 1,500 characters: 14.10 Neurons
- The main experiment's 3,600 messages and gradings would then use about 53,822 Neurons, with 0.85 per message written, as in the noise test

## Wording, round 8

Asks for less detail. In round 7, Llama rejected many short but clear messages.

- Grader: `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, which returned the name `@cf/meta/llama-3.3-70b-instruct-fp8-fast`
- Started on 2026-12-25
- Says what changed: "Does the message tell a reader what was changed? Naming the thing that was fixed, added, removed or updated is enough for a yes, even if details or other parts of the change are missing. It is a no only if the message would fit almost any change, such as "make some changes" or "change some tests"."
- Explains why: dropped
- Avoids inventing things: dropped

| Question | Messages by | Right answer | Grader agreed | Accuracy | 95% interval |
| --- | --- | --- | --- | --- | --- |
| Says what changed | developer | yes | 17 of 22 | 77.3% | 56.6% to 89.9% |
| Says what changed | developer | no | 6 of 10 | too few to say |  |
| Says what changed | AI | yes | 68 of 68 | 100.0% | 94.7% to 100.0% |
| Says what changed | AI | no | 6 of 7 | too few to say |  |

3 messages got no usable grading in 3 tries, so the counts leave them out.

- Per grading: 21.92 Neurons, for 715 tokens in and 4 out on average
- Per grading of a code change of up to 1,500 characters: 14.96 Neurons
- The main experiment's 3,600 messages and gradings would then use about 56,930 Neurons, with 0.85 per message written, as in the noise test

## Wording, round 9

Asks two questions in one call, as the study did, because Llama often answered a second question that wasn't there. Also says that only naming a file is a no.

- Grader: `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, which returned the name `@cf/meta/llama-3.3-70b-instruct-fp8-fast`
- Started on 2026-12-25
- Says what changed: "Does the message tell a reader what was changed? Naming what was fixed, added, removed or updated is enough for a yes, even if details or other parts of the change are missing. It is a no if the message only names a file, such as "change main.py", or would fit almost any change, such as "make some changes"."
- Explains why: "Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("to make it easier to read", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no."
- Avoids inventing things: dropped

| Question | Messages by | Right answer | Grader agreed | Accuracy | 95% interval |
| --- | --- | --- | --- | --- | --- |
| Says what changed | developer | yes | 17 of 25 | 68.0% | 48.4% to 82.8% |
| Says what changed | developer | no | 9 of 10 | too few to say |  |
| Says what changed | AI | yes | 68 of 68 | 100.0% | 94.7% to 100.0% |
| Says what changed | AI | no | 6 of 7 | too few to say |  |
| Explains why | developer | yes | 9 of 11 | too few to say |  |
| Explains why | developer | no | 57 of 59 | 96.6% | 88.5% to 99.1% |
| Explains why | AI | yes | 4 of 7 | too few to say |  |
| Explains why | AI | no | 49 of 49 | 100.0% | 92.7% to 100.0% |

- Per grading: 22.79 Neurons, for 793 tokens in and 8 out on average
- Per grading of a code change of up to 1,500 characters: 15.79 Neurons
- The main experiment's 3,600 messages and gradings would then use about 59,907 Neurons, with 0.85 per message written, as in the noise test
