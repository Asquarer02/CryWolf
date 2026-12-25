<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-on-dark.svg">
    <img src="docs/images/logo.svg" alt="CryWolf" width="360">
  </picture>
</h1>

**CryWolf: know when your prompt really got worse.**

CryWolf is a GitHub Action for people who keep their LLM prompts in a repo. When a pull request changes a prompt, it tests the old and new versions on the same cases and comments with a verdict: is the drop in the score real, or just chance?

![One unchanged prompt, tested ten times, scores between 10% and 60%. Nothing changed, so the difference is luck.](docs/images/crywolf-readme.gif)

> [!NOTE]
> CryWolf is at an early stage and has no release yet. See [what it can't do yet](#what-it-cant-do-yet).

## Why the name?

In the story, the boy cries wolf so often that nobody comes when the wolf is real. Prompt tests can do the same. A model answers differently each time, so a score can fall when nothing got worse. After a few false alarms, people stop looking.

We tested one unchanged prompt against itself, 10 times on 10 cases. Its score moved between 10% and 60%. With three runs per case, a check that fails on any 5-point drop would have raised a false alarm in 37% of the comparisons. That is one unsteady prompt and a small test, so other prompts will vary less or more. [The noise test](lab/noise-test/README.md) has the details and its limits.

## What you get

One comment on the pull request, updated on every push. This is an example: the answers, token counts and times are made up, but CryWolf's own code worked out the results and wrote the comment.

> **❌ CryWolf: Worse**
>
> <p><code>prompts/commit-message.md</code>: the drop is unlikely to be chance, and it is at or over your limit of 10 points.</p>
>
> | | Old prompt | New prompt |
> | --- | --- | --- |
> | Pass rate | 91.3% | 74% |
> | Tokens in, per answer | 150.9 | 147.9 |
> | Tokens out, per answer | 13.1 | 15.4 |
> | Typical response time | 0.84 s | 0.89 s |
>
> - **Difference:** −17.3 points (95% interval: −29.6 to −3.7)
> - **Smallest drop this check can detect:** 22.5 points
> - **Your limit:** 10 points
>
> The old prompt's answers were reused from an earlier run. CryWolf reran 5 old cases and found no clear difference.
>
> **16 of 50 cases changed**
>
> <details open><summary><code>Case 3: Wrong total</code> passed 3 of 3 before, 0 of 3 now</summary>
>
> <p>Old prompt, an answer that passed:</p>
>
> <pre>Add tax to the price instead of subtracting it</pre>
>
> <p>New prompt, an answer that failed. It <code>has 105 characters, over 72</code>:</p>
>
> <pre>Fix the price calculation
>
> The tax was subtracted from the price. It is now added, so the total is right.</pre>
>
> </details>
>
> _The other 15 are left out here._
>
> <p><sub>50 cases · 3 runs each · answers by <code>example-model</code></sub></p>

There are five verdicts:

| Verdict                | Meaning                                                         | Check                                                   |
| ---------------------- | --------------------------------------------------------------- | ------------------------------------------------------- |
| **Worse**              | The drop is unlikely to be chance, and is at or over your limit | Fails                                                   |
| **Better**             | The gain is unlikely to be chance                               | Passes                                                  |
| **No meaningful drop** | Any drop is likely smaller than your limit                      | Passes, with a warning if there is a real, smaller drop |
| **Not enough tests**   | A drop as big as your limit is still possible                   | Passes with a warning                                   |
| **Incomplete**         | Too many model calls failed to compare the prompts fairly       | Passes with a warning                                   |

## Quick start

You need a prompt in your repo and a key for a model provider with an OpenAI-compatible API.

**1. Save the key** as a repository secret named `MODEL_API_KEY`, under Settings → Secrets and variables → Actions.

**2. Put the prompt in a file**, such as `prompts/commit-message.md`. Each case's input goes where it says `{{input}}`.

```text
Write a one-line git commit message for this change:

{{input}}
```

**3. Write some cases.** Each has an input, and checks that a good answer passes.

```yaml
# tests/cases.yml
- name: Wrong total
  input: |
    -return price - tax;
    +return price + tax;
  checks:
    contains: tax
    length: { max: 72 }
- name: Readme typo
  input: |
    -Run `npm instal` to begin.
    +Run `npm install` to begin.
  checks:
    matches: "(?i:typo|spelling|npm install)"
    length: { max: 72 }
```

Two cases are enough to try it, but not for a useful verdict. Fewer than six can never show a real change, and [at least 50 is a good start](#how-many-cases-do-you-need).

**4. Add the config.**

```yaml
# crywolf.yml
prompt: prompts/commit-message.md
cases: tests/cases.yml
model:
  base_url: https://openrouter.ai/api/v1
  name: ibm-granite/granite-4.2-8b
runs: 3 # how often each prompt answers each case
biggest_ok_drop: 10 # in points
max_calls: 700 # optional, stops a mistake from using up your quota
```

**5. Add the workflow.**

```yaml
# .github/workflows/crywolf.yml
name: CryWolf

on:
  pull_request:
  push:
    branches: [main] # saves answers for pull requests

permissions:
  contents: read
  pull-requests: write

# A new push to a pull request replaces its running check.
concurrency:
  group: crywolf-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  crywolf:
    runs-on: ubuntu-latest
    steps:
      - uses: Asquarer02/CryWolf@main
        with:
          api_key: ${{ secrets.MODEL_API_KEY }}
```

**6. Merge all of this first.** Then change the prompt in a new pull request, and CryWolf comments on it. It needs an old version to compare with, so the pull request that adds the prompt gets no verdict.

[Setting up CryWolf](docs/configuration.md) lists every setting and check.

### Questions that code can't check

Code can check an answer's length, but not whether it tells the truth. For that, add a grader to the config and yes/no questions to your cases. A second model then grades each answer:

```yaml
# crywolf.yml
grader:
  base_url: https://openrouter.ai/api/v1
  name: google/gemma-4-26b-a4b-it
  max_tokens: 1500
```

```yaml
# tests/cases.yml
- input: |
    -const TIMEOUT_MS = 1000;
    +const TIMEOUT_MS = 5000;
  facts: The payment provider often takes 3 seconds to answer.
  questions:
    - Does the message say what changed?
    - Is every claim in the message supported by the change or the facts?
```

An answer passes only if every check passes and every question gets a yes. The grader isn't told which prompt wrote the answer. [More about the grader](docs/configuration.md#the-grader).

To see whether you can trust the grader, label some answers yourself and run `npx github:Asquarer02/CryWolf grader-report tests/labels.yml`. It shows how often the grader agrees with you, and where it doesn't. [How to label answers](docs/configuration.md#can-you-trust-the-grader).

### Already using Promptfoo?

Keep your tests. Save the results for the old and the new prompt as JSON, and one command gives the verdict without any model calls:

```sh
npx github:Asquarer02/CryWolf promptfoo old.json new.json
```

[How to make the two files](docs/configuration.md#if-you-use-promptfoo).

## How it decides

1. **It runs both prompts** on every case, several times each. The old prompt is the one your branch started from.
2. **It compares them case by case.** Running a case more often makes its score steadier, but it still counts as one case.
3. **It asks what luck would do.** If the prompts were equally good, each case could as easily have moved the other way. CryWolf flips the changes in up to 10,000 combinations to see what luck alone gives. If a change this large turns up 5% of the time or less, the change is real. With [`stop_early`](docs/statistics.md#stopping-early), the rule is stricter, because it looks more than once.
4. **It compares a real drop with your limit**, `biggest_ok_drop`. At or over the limit, the check fails.

Every result also states the smallest drop it could detect, so you know what a pass might have missed. [How CryWolf decides](docs/statistics.md) explains the method, with examples.

## How many cases do you need?

Start with at least 50 cases and 3 runs. More cases help more than more runs. These are the smallest drops CryWolf would notice about 80% of the time, from simulations with 3 runs:

| Cases | Steady prompt | Unsteady prompt |
| ----: | ------------: | --------------: |
|    20 |     35 points |       34 points |
|    50 |     16 points |       20 points |
|   100 |     10 points |       13 points |
|   150 |      7 points |       10 points |

The steady prompt is an assumption: it passes about 90% of the time. The unsteady one behaves like the prompt in our noise test, which passed 45% of the time. [The full tables](docs/statistics.md#how-many-cases-do-you-need) cover more sizes, and how often an unchanged prompt gets a clear pass.

## What a check costs

A check makes `cases × runs × 2` model calls. With 50 cases and 3 runs, that is 300.

The old prompt's half can be saved. The workflow above also runs on pushes to `main`, where it stores that prompt's answers in GitHub's cache. Pull requests reuse them and rerun only five old cases, to see if the model has clearly changed. That makes 155 calls instead of 300. Saving takes 150, once for each change to the prompt, cases or settings on `main`. [More about saved answers](docs/configuration.md#saved-answers).

A second, weekly workflow can tell you when the model itself has changed. It runs all your cases again on the prompt that nobody edited, compares the answers with the saved ones, and fails if the difference is unlikely to be chance. [Set up the weekly check](docs/configuration.md#checking-the-model-every-week).

Cases with questions need up to as many again for grading. The log says how many to expect before the first one.

With `stop_early: true`, a check stops as soon as the result is clear, so a big drop takes about a third of the calls. It works best with 100 cases or more. [How stopping early works](docs/statistics.md#stopping-early).

Set `max_calls` in the config to limit them. A check that could need more fails before it makes any. Failed calls and unreadable replies are tried again, with up to five requests per call. Neither number counts those repeats, so leave some room in your quota. [More about model calls](docs/configuration.md#model-calls).

A pull request that doesn't change the prompt makes no calls. CryWolf itself has no server or account. You pay only your model provider, and GitHub for Actions minutes if your plan charges for them.

## Scores over time

An optional second workflow draws one page of your scores on `main`: how they moved, when a model changed, and which cases keep flipping. It makes no model calls and keeps the page on a branch of your repo, so there is nothing to host. [Set up the score history](docs/history.md).

## Security

- **Permissions:** it needs to read your files and write pull request comments, nothing else. The optional [score history](docs/history.md) has a workflow of its own, which saves to a branch.
- **Forks:** pull requests from forks are skipped, because GitHub doesn't share secrets with them.
- **Keys:** they come from repository secrets, and CryWolf hides them in its logs and comments.
- **Model output:** it is shown as plain text, so an answer can't add links or images to the comment, or notify anyone with an `@`.
- **What is sent:** your prompt and cases go to the model provider you choose. The grader gets the inputs, facts, questions and answers, but not the prompt.

## What it can't do yet

- **A pull request check only notices large changes in the model.** Rerunning five cases can miss a smaller one, and then saved answers from the older model are compared with new ones. The [weekly check](docs/configuration.md#checking-the-model-every-week) uses every case, but it has only been tested with a stand-in for GitHub and the model.
- **It hasn't been proven on real models.** Its tests use a stand-in for the model. We haven't yet checked the grader against people, or measured how often the verdict is right outside simulations.

There is no release, so `@main` can change under you. For a fixed version, use a full commit hash instead of `main`.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to run the tests, the build and the experiments. CryWolf is written in TypeScript.

## Credits

The noise test's code changes come from the study _Evaluating Generated Commit Messages with Large Language Models_ by Zeng et al. ([arXiv 2507.10906](https://arxiv.org/abs/2507.10906)), which took them from [CommitBench](https://huggingface.co/datasets/Maxscha/commitbench_long). Neither dataset is copied here.
