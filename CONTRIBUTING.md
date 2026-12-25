# Contributing

You need Node 24. Run `npm ci` once, then:

| Task                                  | Command             |
| ------------------------------------- | ------------------- |
| Run the tests                         | `npm test`          |
| Check linting and formatting          | `npm run lint`      |
| Fix formatting and safe lint problems | `npm run format`    |
| Check types                           | `npm run typecheck` |
| Build the action                      | `npm run build`     |

GitHub runs the action straight from `dist/`, so run `npm run build` and commit the result whenever you change `src/`, `build.ts`, the version or a dependency. CI fails if `dist/` is out of date. The build also collects the licences of the packages it contains in `dist/licenses.txt`.

## Where things are

| Folder          | What it holds                                                                    |
| --------------- | -------------------------------------------------------------------------------- |
| `src/action/`   | The action: the check on a pull request, saving answers, and the weekly check    |
| `src/core/`     | Asking models, judging answers and deciding the verdict. Knows nothing of GitHub |
| `src/github/`   | Reading prompts, keeping saved answers, and writing the comment and the report   |
| `src/history/`  | The page of scores over time                                                     |
| `src/commands/` | The commands that people run themselves                                          |
| `dist/`         | The build of `src/` that GitHub runs. Never edit it by hand                      |
| `history/`      | The second action's `action.yml`                                                 |
| `test/`         | The tests of `src/` and `lab/`                                                   |
| `lab/`          | Our experiments, with their code, raw results and notes                          |
| `prompts/`      | The prompt behind `npm run commit-message`, and its cases                        |
| `site/`         | The website                                                                      |

Tests run the whole action through `runAction` and replace only the outside world: the GitHub runner, GitHub's API and cache, and the model provider. See `test/action.test.ts`. Lab commands are tested the same way, through the function behind the command and with a stand-in provider.

[docs/configuration.md](docs/configuration.md) describes the config, the cases and the workflow. Update it when you change them. Also check the [README](README.md), whose picture of a comment comes from a real pull request in a private demo repo and whose list of missing features shrinks as they are built.

The lab uses `src/core/` too, so keep GitHub out of it. `src/action/run-action.ts` picks what to do from the event that started the workflow.

Saved answers are reused by a key made from the prompt, cases and settings. If you change how CryWolf asks a model, judges an answer or stores it, raise `FORMAT` in `src/core/saved-answers.ts`, or old answers will be reused, and the weekly check will blame the model.

The [score history](docs/history.md) is an action of its own, in `history/action.yml`. `src/history-main.ts` starts it, and `src/history/run-history.ts` finds the answers that the main action saved and keeps its scores on a branch. `src/history/page.ts` draws the page with the website's look: the drawings are bundled, and the colours and fonts are read from `site/src/theme` when it runs. If you change what `history.json` holds, make sure older files can still be read. See `test/history.test.ts`.

`src/cli.ts` starts the commands in `src/commands/`, such as `node src/cli.ts grader-report`. They are built into `dist/cli.cjs`. The `promptfoo` command reads files that another tool writes, so `test/promptfoo/` holds two real ones. If you add support for a newer version, check it against files that version made. How often the grader agrees with people is worked out in `src/core/agreement.ts`, so the lab can count the same way.

The verdict statistics are also tested directly, because checking the false alarm rate takes thousands of comparisons. [docs/statistics.md](docs/statistics.md) explains the method.

## Commit messages

`npm run commit-message` drafts a message for the staged changes. It needs the Cloudflare variables from the [provider test](#provider-test), and sends the changes to Cloudflare.

CryWolf guards the prompt it uses, `prompts/commit-message.md`. A pull request that changes the prompt gets a verdict from 50 real changes in `prompts/commit-message-cases.yml`. The workflow runs the action's code from the same pull request, and needs the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

## The study data

`npm run study-data` prepares the public human ratings that the grader is tested against. The data must never be committed. See [`lab/study-data`](lab/study-data/README.md).

## Provider test

`npm run provider-test` makes about 20 real model calls and writes the results to `lab/provider-test/`. A provider is skipped if its variables are not set:

| Provider   | Variables                                     |
| ---------- | --------------------------------------------- |
| Cloudflare | `CLOUDFLARE_API_KEY`, `CLOUDFLARE_ACCOUNT_ID` |
| Mistral    | `MISTRAL_API_KEY`                             |
| OpenRouter | `OPENROUTER_API_KEY`                          |

If a proxy adds your keys to each request, set the key variables to any placeholder, and set `NODE_USE_ENV_PROXY=1`.

## Noise test

`npm run noise-test` runs one prompt against itself 10 times on 10 cases, to see how much its score moves by chance. It needs the study data and the Cloudflare variables above. It continues where it stopped, and makes no calls once finished. See [`lab/noise-test`](lab/noise-test/README.md).

## Grader test

`npm run grader-test` checks how often the grader agrees with the study's human ratings. It needs the study data and the Cloudflare variables above, and continues where it stopped. See [`lab/grader-test`](lab/grader-test/README.md).

## Main experiment

`npm run experiment` tests CryWolf's verdict on versions of one prompt, some of them broken on purpose. It needs the study data, the Cloudflare variables above and a finished grader test, and continues where it stopped. See [`lab/experiment`](lab/experiment/README.md).

## Website

The site in `site/` has its own packages, so run `npm ci` there too. Then, in `site/`:

| Task                              | Command             |
| --------------------------------- | ------------------- |
| Work on the site                  | `npm run dev`       |
| Run its tests                     | `npm test`          |
| Check types                       | `npm run typecheck` |
| Build it as it would be published | `npm run build`     |

- **Numbers:** pages work out the noise test's results from its raw results, and read the main experiment's and the grader test's from the notes that the lab generates. Don't type results by hand. If those notes change, the site's tests show which figures did, so read the text on the results page again.
- **The look:** colours, fonts and drawings are all in [`site/src/theme`](site/src/theme/README.md).
- **Publishing:** the "Publish the website" workflow only runs when someone starts it, and needs GitHub Pages turned on.

## Releasing

Only the owner decides when a version goes out.

1. Set the new version in `package.json`, `package-lock.json`, and the examples in the README and `docs/` that name one. Move the notes under "Unreleased" in [the changelog](CHANGELOG.md) to that version, and run `npm run build`.
2. Merge that, then tag the commit with a release that is also published to the GitHub Marketplace. Version 1.0.0 has the tag `v1.0`.
3. Never move a tag that people may use.
