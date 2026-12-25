# Study data

`npm run study-data` prepares the messages that test CryWolf's grader. They come from the replication package of _Evaluating Generated Commit Messages with Large Language Models_ (Zeng et al., [arXiv 2507.10906](https://arxiv.org/abs/2507.10906)): 400 commits, each with a developer-written and an AI-written message, scored 0-4 by six people for what changed and why.

The command downloads the two files it needs and writes `labelled.json` beside them, in `~/.cache/crywolf/study-data`. Use another folder with:

```sh
npm run study-data -- --folder ~/somewhere-else
```

If the [anonymous link](https://anonymous.4open.science/r/4k8asu) stops working, put your own copies of `datasets/commits.csv` and `datasets/human_ratings.csv` in the folder. Files already there are used instead of downloading.

**Never commit the data.** The command refuses any folder inside a Git repository, even an ignored one, and a test fails if the study's files turn up in this one. Tests use made-up messages.

## What is in `labelled.json`

- `commits` has each commit's `hash`, its `diff`, and its `use`: 100 are for improving the grader's wording (`wording`) and 300 for the final test (`final`). The split depends only on the hashes, so it is always the same.
- `messages` has each message with its commit, its writer and the right `answers` to the grader's questions. The exact shape is in [`label.ts`](label.ts).

| Answer            | Yes                                | No                               |
| ----------------- | ---------------------------------- | -------------------------------- |
| `saysWhat`        | Five or six raters scored it 3-4   | Five or six raters scored it 0-1 |
| `explainsWhy`     | Five or six raters scored it 3-4   | Five or six raters scored it 0-1 |
| `avoidsInventing` | Assumed for the original of a copy | A copy with a mistake we planted |

An answer the raters didn't agree on is left out, and so is a message with neither of the first two.

## Planted mistakes

Every message that raters agree says what changed gets a copy with one false claim added, such as "Adds unit tests for this." A claim is only used when nothing in the message or the code change is related to it. For example, the caching claim is kept away from changes with signs of storing a result, such as assigning to `self` or `this`, because it could then be true. The choice depends only on the message's `id`, so it is always the same. The wording and final-test commits get different claims, so the wording can't be tuned to the mistakes in the final test.

Three limits to state with any result:

- Nobody rated whether the original messages invent things. "Yes" is assumed, because raters agreed that they describe the change well.
- Every mistake is a whole sentence from a fixed list ([`planted.ts`](planted.ts)), added after the first paragraph. Subtler mistakes, such as a wrong name or number, are not covered.
- Some groups in the final test are small, as the counts below show. With 27 messages, three wrong answers already put accuracy below 90%.

## Counts

From the files as downloaded on 24 December 2026:

| Question          | Writer    | Yes | No  | Dropped | Yes in final test | No in final test |
| ----------------- | --------- | --- | --- | ------- | ----------------- | ---------------- |
| Says what changed | Developer | 131 | 37  | 232     | 106               | 27               |
| Says what changed | AI        | 268 | 48  | 84      | 200               | 41               |
| Explains why      | Developer | 58  | 197 | 145     | 47                | 138              |
| Explains why      | AI        | 36  | 204 | 160     | 29                | 155              |

Of 800 messages, 686 have at least one agreed answer and 114 were dropped. There are 399 planted copies.

| Use        | Commits | Messages | Planted copies |
| ---------- | ------- | -------- | -------------- |
| Wording    | 100     | 173      | 93             |
| Final test | 300     | 513      | 306            |

## Licences

Checked on 24 December 2026.

- **The study's package:** none stated. It has no licence file, and its README and Python package details don't mention one, so assume all rights are reserved.
- **CommitBench**, where the commits come from: [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), according to its [Zenodo record](https://zenodo.org/records/10497442) and [paper](https://arxiv.org/abs/2403.05188). It needs credit and allows non-commercial use only. Its [Hugging Face page](https://huggingface.co/datasets/Maxscha/commitbench_long) says only "cc". The paper says the commits come from repositories with an MIT licence.

So we publish only our own results, credit both papers, and don't copy the study's messages or code changes into this repo or an article.
