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

| Input          | Default                  | Meaning                                                   |
| -------------- | ------------------------ | --------------------------------------------------------- |
| `api_key`      |                          | The key for your model provider, from a repository secret |
| `config`       | `crywolf.yml`            | The config file. For several prompts, one file per line   |
| `github_token` | the workflow's own token | Reads the files and writes the comment                    |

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

| Field              | Default  | Meaning                                                                                 |
| ------------------ | -------- | --------------------------------------------------------------------------------------- |
| `prompt`           | required | The prompt file, from the top of the repo                                               |
| `cases`            | required | The file with the cases                                                                 |
| `model.base_url`   | required | Any OpenAI-compatible address, without `/chat/completions`                              |
| `model.name`       | required | The model name your provider expects                                                    |
| `model.max_tokens` | none     | The longest answer to ask for. Without it, your provider's own limit applies            |
| `runs`             | 3        | How often each prompt answers each case                                                 |
| `biggest_ok_drop`  | 10       | In points. A real drop this big or bigger fails the check, and a smaller one only warns |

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

An answer passes only if every check passes. Each case needs at least one.

| Check        | Passes when the answer                                                                    |
| ------------ | ----------------------------------------------------------------------------------------- |
| `contains`   | includes this text, with the same capitals. Takes a list too                              |
| `matches`    | matches this JavaScript regular expression. Takes a list too. `(?i:...)` ignores capitals |
| `valid_json` | is valid JSON and nothing else. The only value is `true`                                  |
| `length`     | has at least `min` and at most `max` characters. Give one or both                         |

Spaces and line breaks around an answer are ignored.

[How many cases do you need?](statistics.md#how-many-cases-do-you-need) At least 50 with 3 runs is a good start.

## What gets compared

- **Old** is the prompt where the pull request branched off, and **new** is the prompt at its latest commit. Changes made on `main` since then don't count.
- Both use the cases, model and settings of the pull request.
- If the pull request points the config at another prompt file, the old file is compared with the new one.
- A new prompt has nothing to be compared with, so no calls are made. The same happens if you move the config file and change the prompt in one pull request, so move the config on its own first.
- Changing only the cases or the config doesn't start a check.

The check takes `cases × runs × 2` model calls, plus up to four retries for a call that fails. [How CryWolf decides](statistics.md) explains the verdict.
