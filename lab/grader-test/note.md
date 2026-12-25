# Grader test

Generated from the saved results. It compares the grader's yes/no answers with the study's human ratings, and with the mistakes we planted.

The rule, fixed before the first real run: a question is good enough if the grader is right at least 90% of the time in all four groups, which are "yes" and "no" answers for developer and AI messages. If any group is below that, the question or the grader is dropped or replaced.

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
