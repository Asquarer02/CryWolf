# Changelog

What changed for people who use CryWolf. Each version is a tag that never moves. The [releases](https://github.com/Asquarer02/CryWolf/releases) say more about each one, including how far it was tested.

## Unreleased

Nothing yet.

## 1.0.0 (`v1.0`), 25 December 2026

- Listed on the GitHub Marketplace as [CryWolf Prompt Check](https://github.com/marketplace/actions/crywolf-prompt-check).
- The [page of scores over time](docs/history.md) and the [Promptfoo command](docs/configuration.md#if-you-use-promptfoo) are no longer previews.
- The licences of the bundled packages ship with the action, in `dist/licenses.txt`.
- A config from v0.1 or v0.2 works as it is.

## 0.2.0 (`v0.2`), 25 December 2026

- [`stop_early`](docs/statistics.md#stopping-early) skips the remaining runs once the result is clear. It is off by default.
- A [weekly check](docs/configuration.md#checking-the-model-every-week) fails if the model's answers have shifted more than chance explains.
- A [report on your grader](docs/configuration.md#can-you-trust-the-grader) shows how often it agrees with your own labels.
- A config from v0.1 works as it is.

## 0.1.0 (`v0.1`), 25 December 2026

The first release: five verdicts, checks by code and by a grader, any provider with an OpenAI-compatible API, saved answers, and `max_calls`.
