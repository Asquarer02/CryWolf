<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-on-dark.svg">
    <img src="docs/images/logo.svg" alt="CryWolf" width="360">
  </picture>
</h1>

**CryWolf: know when your prompt really got worse.**

CryWolf is a GitHub Action for people who keep their LLM prompts in a repo. When a pull request changes a prompt, it tests the old and new versions on the same cases and comments with a verdict: is the drop in the score real, or just chance?

**[Website](https://asquarer02.github.io/CryWolf/)** · [Marketplace](https://github.com/marketplace/actions/crywolf-prompt-check) · [Setup guide](docs/configuration.md) · [Test size calculator](https://asquarer02.github.io/CryWolf/calculator/) · [Article](https://medium.com/@asquarer2002/can-you-trust-an-ai-to-tell-you-your-prompt-got-worse-5a49cc25c25d)

![One unchanged prompt, tested ten times, scores between 10% and 60%. Nothing changed, so the difference is luck.](docs/images/crywolf-readme.gif)

A model answers differently each time, so a score can fall when nothing got worse. We tested one unchanged prompt 10 times on 10 cases, and [its score moved between 10% and 60%](lab/noise-test/README.md). If a check fails on drops like that, it cries wolf, and people stop looking.

## What you get

One comment on the pull request, updated on every push. This is a real one, from a change that asked for every detail and forgot the length limit. The other 22 changed cases are left out here.

<img src="docs/images/comment.png" width="700" alt="CryWolf's comment: Worse. The pass rate fell from 91.3% to 66.7%, a drop of 24.7 points with a 95% interval from 36.5 to 10.7. The limit is 10 points. 27 of 50 cases changed, each with an answer that passed and one that failed.">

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

Two cases are enough to try it, but not for a useful verdict. Fewer than six can never show a real change, and [at least 50 is a good start](#how-many-cases-and-what-does-it-cost).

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
    timeout-minutes: 60
    steps:
      - uses: Asquarer02/CryWolf@v1.0
        with:
          api_key: ${{ secrets.MODEL_API_KEY }}
```

**6. Merge all of this first.** Then change the prompt in a new pull request, and CryWolf comments on it. It needs an old version to compare with, so the pull request that adds the prompt gets no verdict.

The [setup guide](docs/configuration.md) lists every setting and check.

### Questions that code can't check

Code can check an answer's length, but not whether it tells the truth. For that, add yes/no questions to your cases, such as "Is every claim in the message supported by the change?". A second model, the grader, then answers them for each answer. [How to add a grader](docs/configuration.md#the-grader).

## How it decides

1. **It runs both prompts** on every case, several times each.
2. **It compares them case by case**, and works out how often luck alone would give a change this large. If that is 5% of the time or less, the change is real. This is a paired permutation test.
3. **It compares a real drop with your limit**, `biggest_ok_drop`. At or over the limit, the check fails.

Every result also states the smallest drop it could detect, so you know what a pass might have missed. [How CryWolf decides](docs/statistics.md) explains the method, with examples.

## How well does it work?

We tested CryWolf on ten versions of one prompt that writes commit messages, with real models. They were the original, three identical copies, two rewordings and four versions that we broke on purpose. Each ran 3 times on 120 code changes, which made 3,600 messages. We compared every version with the original, with a limit of 10 points.

- **No identical copy failed.** A check that fails on any drop failed two of the three.
- **Three of the four breaks failed.** The fourth, without the rule against guessing, scored 4.3 points lower. CryWolf said "Not enough tests" and warned.
- **One rewording that we thought was harmless scored 8.7 points lower.** CryWolf warned that the drop was real, but let it pass, because it was under the limit. The other got "Not enough tests".
- **A simple "fail on a 5-point drop" rule did just as well** on the copies and the breaks.

The two rules differ in smaller checks. We drew many checks of 50 code changes from the same answers, and counted how often each rule failed the check:

| New prompt                     | CryWolf | 5-point drop | Any drop |
| ------------------------------ | ------: | -----------: | -------: |
| The same prompt, a false alarm |    0.4% |           7% |      48% |
| Without the rule on guessing   |    1.2% |        38.2% |    86.8% |
| With a bad shortcut for tests  |   96.8% |         100% |     100% |
| The two obvious breaks         |    100% |         100% |     100% |

So a fail from CryWolf is more trustworthy, but it misses more small breaks.

The 5-point rule's 7% isn't comparable with the 37% in our video and on the website. That comes from [the ten runs above](lab/noise-test/README.md), with a less steady prompt and only 10 cases.

**Don't read these as general rates.** They cover one prompt, one writing model and one grader, and the table reuses the same few runs. The grader makes mistakes too. In [a separate test](lab/grader-test/README.md), it missed our 90% bar for spotting vague messages written by developers. The project's owner also read 20 of its answers here, 10 passes and 10 fails, and found four of the passes too lenient. So the pass rates may be too high, but the 20 weren't picked at random, so they don't give an error rate. [The main experiment](lab/experiment/README.md) has every number.

## How many cases, and what does it cost?

**Start with at least 50 cases and 3 runs.** In our simulations, that usually notices drops of 16 to 20 points or more. For a 10-point drop, you need about 100 to 150 cases. Try your own numbers in the [calculator](https://asquarer02.github.io/CryWolf/calculator/), or see [the full tables](docs/statistics.md#how-many-cases-do-you-need).

A check makes `cases × runs × 2` model calls, so 50 cases with 3 runs make 300. A grader adds up to as many again.

- **Saved answers cut 300 to 155.** On pushes to `main`, the workflow above saves the current prompt's answers, which takes 150 calls each time the prompt, cases or settings change. Pull requests then reuse them. [More about saved answers](docs/configuration.md#saved-answers).
- **`max_calls` sets a limit.** A check that could need more fails before it makes any. Repeats of failed calls don't count. [More about model calls](docs/configuration.md#model-calls).
- **No prompt change, no calls.** A pull request that leaves the prompt alone costs nothing.

CryWolf itself is free, with no server or account. You pay your model provider, and GitHub for Actions minutes if your plan charges for them.

## Optional extras

- **[Stopping early](docs/configuration.md#stopping-early)** skips the remaining runs once the result is clear. It suits 100 cases or more.
- **[A weekly check of the model](docs/configuration.md#checking-the-model-every-week)** looks for changes your provider made to the model without saying so.
- **[A report on your grader](docs/configuration.md#can-you-trust-the-grader)** shows how often it agrees with answers you labelled yourself.
- **[A page of scores over time](docs/history.md)** shows how your scores on `main` moved and which cases keep flipping.
- **[Verdicts for Promptfoo](docs/configuration.md#if-you-use-promptfoo)** compare two of its results files, so you can keep your tests.

## Security

- **Permissions:** it needs to read your files and write pull request comments, nothing else. The optional page of scores has a workflow of its own, which can write to your repo.
- **Keys:** they come from repository secrets, and CryWolf hides them in its logs and comments. Anyone who can push a branch to your repo can use those secrets, so give write access only to people you trust. [How to protect your key and your bill](docs/configuration.md#protecting-your-key-and-your-bill).
- **Model output:** it is shown as plain text, so an answer can't add links or images to the comment, or notify anyone with an `@`.
- **What is sent:** your prompt and cases go to the model provider you choose. The grader gets the inputs, facts, questions and answers, but not the prompt.
- **What is saved:** the models' answers, in GitHub's cache. Anyone who can open a pull request can read them, so keep secrets out of your cases.

Found a hole? [Report it privately](SECURITY.md).

## What it can't do yet

- **It has been tested on only one kind of prompt.** We don't know yet how often it is right for others.
- **It can't check pull requests from forks.** They are skipped, because GitHub doesn't share secrets with them. A skipped check still shows as passed, so test the prompt yourself before you merge.
- **A pull request check only notices large changes in the model.** It reruns five old cases to see if saved answers still hold. If it misses a change, it compares answers from two versions of the model, and the verdict can be wrong. [How often that works](docs/statistics.md#do-saved-answers-still-hold).
- **The weekly check hasn't caught a real model change yet.** Its alerts and schedule have only been tested with stand-ins.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to run the tests, the build and the experiments.

## License

CryWolf is free to use under the [MIT License](LICENSE). Its build contains other open source packages, and [their licenses](dist/licenses.txt) are included.

## Credits

The code changes in our experiments come from the study _Evaluating Generated Commit Messages with Large Language Models_ by Zeng et al. ([arXiv 2507.10906](https://arxiv.org/abs/2507.10906)), which took them from [CommitBench](https://huggingface.co/datasets/Maxscha/commitbench_long). Neither dataset is copied here.
