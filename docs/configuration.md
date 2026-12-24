# Setting up CryWolf

CryWolf needs a workflow, a config file, a prompt and some cases. It checks a pull request only if the prompt changed.

## The workflow

```yaml
name: CryWolf

on: pull_request

permissions:
  contents: read
  pull-requests: write

# A new push replaces a check that is still running.
concurrency:
  group: crywolf-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  crywolf:
    runs-on: ubuntu-latest
    steps:
      - uses: Asquarer02/CryWolf@main
        with:
          api_key: ${{ secrets.MODEL_API_KEY }}
```

There is no checkout step, because CryWolf reads the files it needs through GitHub's API. Each file can be up to 1 MB.

| Input            | Default                  | Meaning                                                                              |
| ---------------- | ------------------------ | ------------------------------------------------------------------------------------ |
| `api_key`        |                          | The key for your model provider, from a repository secret                            |
| `grader_api_key` | `api_key`                | The key for the [grader](#the-grader). Required if the grader is at another provider |
| `config`         | `crywolf.yml`            | The config file. For several prompts, one file per line                              |
| `github_token`   | the workflow's own token | Reads the files and writes the comment                                               |

All config files share the two keys. If `grader_api_key` is set, every grader gets it, so prompts whose graders are at different providers need a workflow step each. Without it, `api_key` is used if the grader and the model have the same host.

Leave `github_token` alone unless you use a GitHub App. With a personal token, CryWolf can't recognise its own comment and adds a new one on every push.

Pull requests from forks are skipped, because GitHub doesn't share secrets with them. Dependabot's don't get your Actions secrets either, so they fail if they change a prompt.

## The config

```yaml
# crywolf.yml
prompt: prompts/commit-message.md
cases: tests/cases.yml
model:
  base_url: https://openrouter.ai/api/v1
  name: ibm-granite/granite-4.0-h-micro
runs: 3
biggest_ok_drop: 10
```

| Field              | Default  | Meaning                                                                                   |
| ------------------ | -------- | ----------------------------------------------------------------------------------------- |
| `prompt`           | required | The prompt file, from the top of the repo                                                 |
| `cases`            | required | The file with the cases                                                                   |
| `model.base_url`   | required | Any OpenAI-compatible address, without `/chat/completions`                                |
| `model.name`       | required | The model name your provider expects                                                      |
| `model.max_tokens` | none     | The longest answer to ask for. Without it, your provider's own limit applies              |
| `grader`           | none     | The model that answers your [questions](#the-grader). Same three fields as `model`        |
| `runs`             | 3        | How often each prompt answers each case                                                   |
| `max_calls`        | none     | A check that could need more [model calls](#model-calls) than this stops before the first |
| `biggest_ok_drop`  | 10       | In points. A real drop this big or bigger fails the check, and a smaller one only warns   |

`${NAME}` in `base_url` is replaced with the environment variable `NAME`. Cloudflare needs this, because its address contains your account ID:

```yaml
base_url: https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/v1
```

Then add `env: { CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}" }` to the CryWolf step.

## The prompt

`{{input}}` in the prompt is replaced with the case's input. Without it, the input is added after the prompt.

## The cases

```yaml
- name: Fixes a total # optional
  input: |
    -total = a - b
    +total = a + b
  checks:
    contains: total
    length: { max: 72 }
- input: ...
  checks:
    matches: ["^(feat|fix): ", "[^.]$"]
```

An answer passes only if every check passes and every question gets a yes. Each case needs at least one check or question.

| Check        | Passes when the answer                                                                    |
| ------------ | ----------------------------------------------------------------------------------------- |
| `contains`   | includes this text, with the same capitals. Takes a list too                              |
| `matches`    | matches this JavaScript regular expression. Takes a list too. `(?i:...)` ignores capitals |
| `valid_json` | is valid JSON and nothing else. The only value is `true`                                  |
| `length`     | has at least `min` and at most `max` characters. Give one or both                         |

Spaces and line breaks around an answer are ignored.

[How many cases do you need?](statistics.md#how-many-cases-do-you-need) At least 50 with 3 runs is a good start.

## The grader

Some things can't be checked with code, such as whether a message explains the reason for a change. For those, write yes/no questions and name a second model to answer them:

```yaml
# crywolf.yml
grader:
  base_url: https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/v1
  name: "@cf/google/gemma-4-26b-a4b-it"
  max_tokens: 1500
```

```yaml
# tests/cases.yml
- input: |
    -const TIMEOUT_MS = 1000;
    +const TIMEOUT_MS = 5000;
  facts: The payment provider often takes 3 seconds to answer. # optional
  checks:
    length: { max: 72 }
  questions:
    - Does the message say what changed?
    - Is every claim in the message supported by the change or the facts?
```

- **Word each question so that "yes" is the good answer.** One no fails the answer.
- **`facts`** tell the grader what it can't know from the input. The model that writes the answers never sees them.
- **Code checks run first.** An answer that fails one is not sent to the grader.
- **The grader sees** the input, the facts, the answer and the questions. It isn't told whether the old or the new prompt wrote the answer.
- **An answer can try to talk the grader into a yes.** The grader is told to treat it as text to judge, but no model resists this every time.
- **Replies must be a plain yes or no per question.** CryWolf asks up to three times. If the reply still can't be read, the answer is left out, not counted as failed. Many failed gradings can still lower a pass rate, because answers that failed a code check stay in.
- **`max_tokens`** needs room for models that reason before they reply. 1,500 was enough in our tests.

## What gets compared

- **Old** is the prompt where the pull request branched off, and **new** is the prompt at its latest commit. Changes made on `main` since then don't count.
- Both use the cases, model and settings of the pull request.
- If the pull request points the config at another prompt file, the old file is compared with the new one.
- A new prompt has nothing to be compared with, so no calls are made. The same happens if you move the config file and change the prompt in one pull request, so move the config on its own first.
- Changing only the cases or the config doesn't start a check.

[How CryWolf decides](statistics.md) explains the verdict.

## Model calls

Writing the answers takes `cases × runs × 2` model calls. Grading takes up to `cases with questions × runs × 2` more, and fewer if some answers fail their code checks. The log shows what to expect before the first call:

```text
prompts/commit-message.md needs up to 600 model calls: 300 to write answers and up to 300 to grade them, not counting repeats
```

Set `max_calls` in the config to stop a mistake from using up your quota. If a check could need more, it fails before the first call and says why. With several config files, each has its own limit, and one that is over stops them all.

`max_calls` doesn't count repeats, so it is not a cap on requests. A failed call is retried up to four times, and the grader is asked up to three times if its reply can't be read. These multiply: at worst, writing an answer takes 5 requests and grading it takes 15. That is rare, but leave some room in your quota.

## Tokens and response time

The comment compares what an answer took with the old and the new prompt:

- **Tokens in and out** are averages, as your provider counts them. If it leaves the counts out of some replies, those replies don't count towards the average.
- **Typical response time** is a median, so one slow answer doesn't change it much. It covers only the attempt that got the answer, not earlier attempts or the waits between them. Providers have fast and slow moments, so a small difference means little. Calls that never got an answer, such as those that timed out, are missing from it. The comment says how many calls failed.

Grading isn't included, because only the check pays for it. Every case counts equally. As in the pass rate, answers whose grading failed are left out, and so are cases left with answers from only one prompt.
