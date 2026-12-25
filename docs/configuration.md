# Setting up CryWolf

CryWolf needs a workflow, a config file, a prompt and some cases. It checks a pull request only if the prompt changed.

## The workflow

```yaml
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

There is no checkout step, because CryWolf reads the files it needs through GitHub's API. Each file can be up to 1 MB.

| Input               | Default                  | Meaning                                                                              |
| ------------------- | ------------------------ | ------------------------------------------------------------------------------------ |
| `api_key`           |                          | The key for your model provider, from a repository secret                            |
| `grader_api_key`    | `api_key`                | The key for the [grader](#the-grader). Required if the grader is at another provider |
| `config`            | `crywolf.yml`            | The config file. For several prompts, one file per line                              |
| `only_keep_answers` | `false`                  | For the second run of the [weekly check](#checking-the-model-every-week)             |
| `github_token`      | the workflow's own token | Reads the files and writes the comment                                               |

All config files share the two keys. If `grader_api_key` is set, every grader gets it, so prompts whose graders are at different providers need a workflow step each. Without it, `api_key` is used if the grader and the model have the same host.

Leave `github_token` alone unless you use a GitHub App. With a personal token, CryWolf can't recognise its own comment and adds a new one on every push.

The `push` part is optional but saves calls. See [Saved answers](#saved-answers).

Pull requests from forks are skipped, because GitHub doesn't share secrets with them. Dependabot's don't get your Actions secrets either, so they fail if they change a prompt.

## The config

```yaml
# crywolf.yml
prompt: prompts/commit-message.md
cases: tests/cases.yml
model:
  base_url: https://openrouter.ai/api/v1
  name: ibm-granite/granite-4.2-8b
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
| `model.extra_body` | none     | Extra [settings for each request](#the-grader), for options that only some models have    |
| `grader`           | none     | The model that answers your [questions](#the-grader). Same fields as `model`              |
| `runs`             | 3        | How often each prompt answers each case                                                   |
| `stop_early`       | false    | Skips the runs that are left once the [result is clear](#stopping-early)                  |
| `max_calls`        | none     | A check that could need more [model calls](#model-calls) than this stops before the first |
| `biggest_ok_drop`  | 10       | In points. A real drop this big or bigger fails the check, and a smaller one only warns   |
| `reuse_answers`    | true     | Whether the old prompt's answers can be [reused from an earlier run](#saved-answers)      |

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
  extra_body: # optional, sent with every request as it is
    chat_template_kwargs: { enable_thinking: false }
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
- **Replies must be a plain yes or no per question.** CryWolf asks up to three times. If the reply still can't be read, the grading has [failed](#when-calls-fail).
- **`max_tokens`** needs room for models that reason before they reply. With Gemma 4's thinking on, 1,500 was not always enough in [our test](../lab/grader-test/README.md).
- **Turn off a grader's thinking to save quota**, if its provider allows it. In the same test, that made Gemma 4 on Cloudflare about five times cheaper. The setting goes in `extra_body`, and its name differs between providers. `extra_body` refuses `model`, `messages`, `max_tokens` and `stream`, which CryWolf sets itself. Measure the grader [with your own labels](#can-you-trust-the-grader) afterwards.

### Can you trust the grader?

Label some answers yourself, and one command shows how often the grader agrees with you:

```yaml
# tests/labels.yml
- input: |
    -const TIMEOUT_MS = 1000;
    +const TIMEOUT_MS = 5000;
  facts: The payment provider often takes 3 seconds to answer. # optional
  answer: Raise the timeout to 5 seconds
  labels:
    Does the message say what changed?: yes
    Is every claim in the message supported by the change or the facts?: yes
- input: |
    -total = a - b
    +total = a + b
  answer: Fix the total and add tests
  labels:
    Does the message say what changed?: yes
    Is every claim in the message supported by the change or the facts?: no
```

```sh
GRADER_API_KEY=... npx github:Asquarer02/CryWolf#v1.0 grader-report tests/labels.yml
```

Run it at the top of your repo with Node 24. It reads the `grader` in `crywolf.yml`, or in another file with `--config`, and makes one [model call](#model-calls) per answer, not counting repeats. If the address uses a variable such as `${CLOUDFLARE_ACCOUNT_ID}`, set that too.

- **Copy each question exactly** as it is in your cases, and label all the questions of a case, because the grader answers them together. Put a question in quotes if it contains a colon.
- **Label at least 20 answers with yes and 20 with no for each question.** With fewer, the report warns you and gives no percentage. Even 20 out of 20 only shows that the grader is probably right at least 84% of the time, which is what the 95% interval tells you.
- **Use real answers, good and bad, to many different inputs.** Several answers to one input tell you less than the interval suggests. Decide on your labels before you see what the grader says.
- **Yes and no are reported separately**, because a grader that always says yes would look good on average. If it is often wrong where you said no, bad answers pass and CryWolf can miss a worse prompt. If it is often wrong where you said yes, good answers fail.
- **Read the disagreements at the end of the report.** Often the question is unclear, and rewording it helps. Sometimes the label is wrong.
- **Answers that couldn't be graded are left out** and listed as a warning.

## What gets compared

- **Old** is the prompt where the pull request branched off, and **new** is the prompt at its latest commit. Changes made on `main` since then don't count.
- Both use the cases, model and settings of the pull request.
- If the pull request points the config at another prompt file, the old file is compared with the new one.
- A new prompt has nothing to be compared with, so no calls are made. The same happens if you move the config file and change the prompt in one pull request, so move the config on its own first.
- Changing only the cases or the config doesn't start a check.

[How CryWolf decides](statistics.md) explains the verdict.

## Model calls

Writing the answers takes `cases × runs × 2` model calls. Grading takes up to `cases with questions × runs × 2` more, and fewer if some answers fail their code checks. With [saved answers](#saved-answers), it is about half of that. The log shows what to expect before the first call:

```text
prompts/commit-message.md needs up to 600 model calls: 300 to write answers and up to 300 to grade them, not counting repeats
```

### Stopping early

With `stop_early: true` and 3 runs, CryWolf looks at the results after each run and stops once the check clearly passes or fails. A big drop then takes about a third of the calls. The log shows a range, and the comment says how many runs were used and why:

```text
prompts/commit-message.md needs 100 to 600 model calls: 100 to 300 to write answers and up to 300 to grade them, not counting repeats. It stops early if the result is clear
```

It is off by default, because looking more than once has a price: each look needs stronger evidence, so a small test set gets "Not enough tests" more often. It works best with 100 cases or more. A real drop a little under your limit can also fail the check more often. [How it works](statistics.md#stopping-early) has the numbers.

### Setting a limit

Set `max_calls` in the config to stop a mistake from using up your quota. If a check could need more, even one that may stop early, it fails before the first call and says why. With several config files, each has its own limit, and one that is over stops them all.

The [weekly check](#checking-the-model-every-week) only needs room for one set of answers to start.

The limit also covers the calls to replace saved answers that no longer hold. If it leaves no room for that, they aren't reused, so allow 5 calls more than a check needs without them, or 10 with a grader.

`max_calls` doesn't count repeats, so it is not a cap on requests. [Repeats](#when-calls-fail) can add up to four more requests to each call, whatever goes wrong. So a check never sends more than five times the calls it counted. That is rare, but leave some room in your quota.

## Protecting your key and your bill

- **Set a spending limit at your provider**, or use a plan that can't bill you. It is the only limit that holds whatever happens in your repo. `max_calls` only limits one check, not a day or a month.
- **Use a key made for CryWolf** that can call models and nothing else. Then you can replace it without breaking anything.
- **Give write access only to people you trust.** Anyone who can push a branch can change the workflow, or point `base_url` at another address, and so use or read the key.
- **Read changes to the config and the workflows before you merge them**, above all from forks. A fork gets no secrets, but its changes run with yours once they are on `main`.
- **Never run CryWolf on `pull_request_target`.** That event gives secrets to pull requests from forks. CryWolf refuses to run on it.
- **Use an `https` address** in `base_url`. With `http`, the key is sent unencrypted, which is only safe on your own machine or network.
- **Set `max_tokens`** on the model. Without it, a prompt that makes the model ramble costs more on every call.
- **Keep `timeout-minutes`** in the workflow, so that a check that hangs can't use up your GitHub Actions minutes. Raise it if your checks need longer.
- **To rule out any change to the action itself**, put a release's full commit after the `@`, instead of its tag. [The releases page](https://github.com/Asquarer02/CryWolf/releases) links to it.

## Saved answers

The old prompt is the same for every pull request, so its answers don't have to be made each time. When something is pushed to `main`, CryWolf saves the answers of the prompt there in GitHub's cache, and pull requests reuse them. If they are already saved, the push makes no calls. The comment says whether answers were reused.

- **They are reused only for the same** prompt, cases, runs, model and grader, including their addresses, `max_tokens` and `extra_body`. A pull request that changes any of these makes its own.
- **Nothing breaks without them.** GitHub deletes a cache that nobody used for a week. The check then makes the answers itself and keeps them for later pushes to the same pull request. GitHub doesn't let other pull requests read those.
- **Five old cases are rerun on each check**, once each and picked at random. If they [look different](statistics.md#do-saved-answers-still-hold) from the saved ones, all the old answers are made again.
- **A check that [stops early](#stopping-early) saves nothing**, because it has only some of the runs. It can still reuse saved answers, and then compares as many old ones as new ones. Pushes to `main` always save every run, so set that up if you use `stop_early`.
- **Answers with gaps are not saved.** If an answer or a grading [fails](#when-calls-fail) on `main`, CryWolf stops saving that prompt's answers and warns, and the next push tries again.
- **Only the default branch saves for others.** Pushes to other branches do nothing.
- **To replace them by hand**, delete the entries that start with `crywolf-answers-` under Actions > Caches, then rerun the workflow on `main`. Do this when comments keep saying that the saved answers looked different. The [weekly check](#checking-the-model-every-week) does it for you once it is sure.

The cache holds the models' answers. Anyone who can open a pull request can read it, so don't put anything secret in your cases.

The optional [score history](history.md) draws its page from these answers.

Set `reuse_answers: false` to get fresh answers on every check. Then nothing is saved either.

## Checking the model every week

Providers sometimes change a model without saying so. The five reruns on each check only notice large changes. A second workflow can run the full set of cases on the prompt that nobody changed, and compare the answers with the saved ones:

```yaml
# .github/workflows/crywolf-weekly.yml
name: CryWolf weekly

on:
  schedule:
    - cron: "23 5 * * 1" # Monday: checks the model
    - cron: "23 5 * * 4" # Thursday: only keeps the saved answers
  workflow_dispatch: # lets you start it by hand

permissions:
  contents: read

concurrency:
  group: crywolf-weekly

jobs:
  crywolf:
    runs-on: ubuntu-latest
    timeout-minutes: 60
    steps:
      - uses: Asquarer02/CryWolf@v1.0
        with:
          api_key: ${{ secrets.MODEL_API_KEY }}
          only_keep_answers: ${{ github.event.schedule == '23 5 * * 4' }}
```

Give the step the same inputs and `env` as in your other workflow, or it won't find the saved answers.

**The Thursday run makes no model calls.** GitHub deletes a cache that nobody used for a week, and a repo without pull requests that week would lose the answers just before they are needed. If you change that `cron` line, change the last line too.

**The run fails if the model changed**, and its page shows what moved. That is the alert: GitHub notifies the person who last edited the schedule about failed runs, unless they turned that off. It fails when either is true:

- **The pass rate rose or fell more than chance explains**, by the [same statistics](statistics.md#has-the-model-changed) as a check. `biggest_ok_drop` plays no part, because a small real change also makes the saved answers wrong.
- **A model with another name answered or graded**, even if the pass rate is the same.

We haven't seen an alert for a real model change yet. Alerts and the schedule have only been tested with stand-ins.

After an alert, the old saved answers are no longer used, not even where an open pull request had saved the same set for itself. A pull request that also changes the cases or settings has a set of its own under another key, which only the [five reruns](#saved-answers) check. The run makes and saves a new set, so the next one compares with the model as it is now.

- **It needs saved answers.** If there are none, it warns and makes them, and the next run can compare. Prompts with `reuse_answers: false` are left out, because nothing of theirs is saved. If that is all of them, the run warns.
- **The saved answers stay as they are when nothing changed.** So a model that drifts a little every week is still noticed once the changes add up.
- **It makes half the calls of a check without saved answers**, and as many again if the model changed. [`max_calls`](#model-calls) covers both. If it leaves no room for the second half, the old answers are dropped, and the next run or push to `main` makes new ones.
- **Failed calls never raise an alert.** If more than 20% of the fresh answers are missing or ungraded, the run passes with a warning and changes nothing. With fewer, a case without any graded answer is left out.
- **Trouble with GitHub's cache can hide a change.** If the saved answers can't be read, the run takes them as missing and makes new ones. If an alert can't retire them, the run's page says how to delete them by hand.
- **It also saves its fresh answers**, in cache entries that start with `crywolf-weekly-`, unless some are missing or ungraded. Nothing is compared with them. They are there so that scores can be followed over time. Like the other [saved answers](#saved-answers), anyone who can open a pull request can read them.
- **It always uses all your runs**, even with `stop_early: true`.
- **It only works on the default branch.** In a public repo, GitHub turns schedules off after 60 days without activity.

## Tokens and response time

The comment compares what an answer took with the old and the new prompt:

- **Tokens in and out** are averages, as your provider counts them. If it leaves the counts out of some replies, those replies don't count towards the average.
- **Typical response time** is a median, so one slow answer doesn't change it much. It covers only the attempt that got the answer, not earlier attempts or the waits between them. Providers have fast and slow moments, so a small difference means little, even more so when the old answers were [reused](#saved-answers) from an earlier run. Calls that never got an answer, such as those that timed out, are missing from it. The comment says how many calls failed.

Grading isn't included, because only the check pays for it. Every case counts equally. Cases left with answers from only one prompt are left out. Answers whose grading failed still count here, because writing them cost the same.

## When calls fail

A failed call never counts as a failed answer, so a slow or busy provider rarely makes a prompt [look worse](statistics.md#how-many-answers-can-be-missing):

- **Timeouts, rate limits, dropped connections and server errors** are retried. A call times out after 60 seconds. If the provider says how long to wait, CryWolf waits that long, but a call fails at once if the wait is over a minute.
- **An empty answer or an unreadable grader reply** is asked for up to three times in all.
- **No call takes more than five requests**, counting every kind of repeat.
- **An answer that still doesn't come is missing**, not failed.
- **An answer whose grading fails** counts for as much as the graded answers to the same case. If two of three answers were graded and one got a yes, the third counts as half a pass. If none could be graded, it counts for as much as the prompt's graded answers to all cases.
- **If more than 20% of either prompt's answers are missing or ungraded, the verdict is Incomplete.** The same goes if every grading of a prompt failed. The check passes with a warning and shows no pass rates. CryWolf starts no new calls once more than 20% have failed. A check that can [stop early](#stopping-early) doesn't stop at a look where over 20% of the answers so far are missing. [Why 20%?](statistics.md#how-many-answers-can-be-missing)

The reruns that check [saved answers](#saved-answers) don't count towards the 20%, because they aren't part of the verdict.

The log gives the reason for each kind of failure.

## If you use Promptfoo

CryWolf can compare two results files from [Promptfoo](https://www.promptfoo.dev), so you don't have to rewrite your tests. Run your tests with the old and the new prompt, then ask for a verdict:

```sh
promptfoo eval --repeat 3 --no-cache -o old.json
# Change the prompt, then:
promptfoo eval --repeat 3 --no-cache -o new.json
npx github:Asquarer02/CryWolf#v1.0 promptfoo old.json new.json
```

This needs Node 24. It makes no model calls and needs no key or config. The limit is 10 points, or whatever you give with `--biggest-ok-drop`. The verdicts are the [same five](statistics.md#the-verdict), and the command fails on "Worse", so it can stop a CI job.

- **Use `--no-cache`.** Otherwise Promptfoo can repeat a saved answer instead of asking for a new one.
- **In CI, set `PROMPTFOO_FAILED_TEST_EXIT_CODE=0`** for the two Promptfoo runs. Otherwise a single failed test stops the job before CryWolf can look.
- **Use the same `--repeat` for both files.** Repeats of a test count as one case. If one file has fewer results for a test, the rest are missing answers.
- **A test is the same in both files** if its vars, assertions, threshold, options and own `provider` are. Its description and place don't matter. Tests found in only one file are listed and left out.
- **Each file needs one prompt and one model.** If your config has several, run one at a time with `--filter-prompts` and `--filter-providers`. Both files must name the same model. If the `providers` in your Promptfoo config changed, such as the temperature, CryWolf warns you. It can't see changes in a file that the config only points to.
- **Errors are not failed answers.** An answer that never came, or that a grading model couldn't judge, is treated [as in the action](#when-calls-fail). Over 20% of them gives Incomplete.

### Supported versions

CryWolf reads version 3 of Promptfoo's JSON results. We tried it on files from Promptfoo 0.113.0, 0.120.27, 0.121.10, 0.121.11 and 0.123.1 to 0.128.0, made with stand-ins for the models. We also ran 0.128.0 once with a real model and a real grader, on 20 tests: a prompt broken on purpose got "Worse", and an unchanged prompt "Not enough tests", as expected with so few. Other formats, such as CSV, YAML and JSONL, give an error.

**Use 0.124.0 or later if a model grades your answers.** Older versions write some failed grading calls like a "no", so CryWolf counts them as failed answers, and warns you that it might. Before 0.121.10 that goes for all of them, and after that still for some assertions, such as `factuality`.

Three limits remain in newer versions too:

- Promptfoo doesn't mark errors in `similar`, `context-faithfulness` and `webhook`. CryWolf recognises them by the reason in the file, but not when `similar` has a list of values. Then a failed call counts as a failed answer.
- The file doesn't say when a test uses `assertScoringFunction`. So CryWolf can't notice that you changed it, and if a grading call also failed, it may count a failed assertion as a failed answer.
- A `javascript` or `python` assertion that calls a model itself has to handle its own errors.
