# Score history

> This is a preview. It comes with v0.2, but isn't supported yet and may change.

One page shows how the scores of your prompts have moved, when a model changed, and which cases keep flipping. It is optional and has a workflow of its own.

It makes no model calls. It uses the answers that the main workflow already [saves on `main`](configuration.md#saved-answers), so that workflow needs its `push` part, and `reuse_answers` can't be `false`. With the [weekly check](configuration.md#checking-the-model-every-week), you also get a score every week.

## The workflow

```yaml
name: CryWolf history

on:
  workflow_run:
    workflows: [CryWolf, CryWolf weekly] # the names of your own workflows
    types: [completed]
    branches: [main]

permissions:
  contents: write

# One run at a time. The others wait, and none is dropped.
concurrency:
  group: crywolf-history
  queue: max

jobs:
  history:
    if: github.event.workflow_run.event != 'pull_request'
    runs-on: ubuntu-latest
    steps:
      - uses: Asquarer02/CryWolf/history@v0.2
```

If a `base_url` in your config uses a variable such as `${CLOUDFLARE_ACCOUNT_ID}`, set it under `env` here too. Without it, the run fails for all your prompts and names the missing variable. No API key is needed.

| Input          | Default                  | Meaning                                                 |
| -------------- | ------------------------ | ------------------------------------------------------- |
| `config`       | `crywolf.yml`            | The config file. For several prompts, one file per line |
| `github_token` | the workflow's own token | Reads the files and saves the page                      |

## Opening the page

The first run that adds a score makes a branch named `crywolf-history`. Open `crywolf-history.html` there, choose **Download raw file**, and open the download in a browser. It is one file with everything in it, so it needs no server and no connection. The log of each run that adds a score links to it.

## Reading the page

- **Each dot is one set of answers** made on `main`: after a change to the prompt, cases or settings, by a weekly check, or when saved answers had to be made again. A push that changed none of those adds nothing.
- **A lower score can be luck.** The page doesn't judge changes. The check on a pull request does that, by comparing two prompts case by case.
- **A yellow flag marks a model change**, when the provider returned another model name for the writing model or the grader. A model that changes without a new name can't be noticed this way, but the weekly check may notice it.
- **A hollow dot marks a prompt change.** A gap in the line means that the cases changed, so the scores on its two sides can't be compared.
- **A case flips** when its result differs from the one before. It passes a score if most of its runs passed. With exactly half, it keeps the result it had. The page also counts the scores in which the runs of a case disagreed.
- **Flips with the same prompt, models and settings** are the ones to look at first, because only chance or an unnoticed model change explains them. Try making the case's checks or questions clearer.
- **Editing a case makes it a new one**, unless you only change its name. Cases you removed are not listed.
- The chart and the counts of flips cover the newest 40 scores. The table lists all of them.

A commit gets no score once a newer one has its own. So running an old workflow run again adds nothing, and if two merges come close together and the newer one finishes first, the older one is left out.

If you undo a prompt change, its old answers count again from that day. They may be the same answers as before, not a new test.

## Where the scores are kept

In your own repo, on the `crywolf-history` branch, as `history.json` next to the page. That is free, needs no other service, and keeps every score for as long as the branch exists. GitHub deletes a cache that nobody used for a week and, by default, a workflow's artifacts after 90 days, so neither would do.

- **The branch shares nothing with your code.** Don't merge it. To start again, delete it.
- **This is why the workflow is separate.** Saving to a branch needs `contents: write`. The main workflow, which runs on pull requests, still only reads your code.
- **It ignores pull requests**, including those from forks, and only reads files from commits on `main`.
- **Anyone who can read the repo can read the page.** It holds the names of your cases, or their inputs if they have no name, and for each case the newest passing and failing answer, up to 1,000 characters. With a failing answer come the code checks it failed and the text of the questions that got a no. Models wrote those answers, so the page shows them as plain text and can't run scripts.
- **If a rule in your repo protects all branches**, let GitHub Actions push to this one.
- **A run fails if `history.json` is damaged**, instead of writing over it. Every earlier version is in the branch's commits.
