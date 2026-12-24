# What the provider test found

Run on 24 December 2026. The results come from [note.md](note.md), which the command builds from [results.json](results.json). Limits that were read elsewhere say so.

**Both planned Cloudflare models are usable for the noise test.** Whether the grader is accurate enough for real use is for Part A of the experiment to settle.

| Provider   | Model                           | Result                                                    |
| ---------- | ------------------------------- | --------------------------------------------------------- |
| Cloudflare | `granite-4.0-h-micro`           | 4 of 4 calls answered in about 1 second each              |
| Cloudflare | `gpt-oss-20b`                   | 6 of 6 calls answered in under 1 second each              |
| OpenRouter | `nemotron-3.5-lightning` (free) | 5 of 5 calls answered in 8 to 14 seconds each             |
| OpenRouter | `gemma-4-31b-it` (free)         | No answer after 5 attempts: "rate-limited upstream"       |
| Mistral    | `mistral-small-latest`          | Not tested, because there is no key and no free API usage |

## Cloudflare

- **Writer:** the four messages are short and on topic. All four came wrapped in quotation marks, although the prompt asked for the message only.
- **Variation:** the same prompt sent twice gave two different wordings.
- **Grader:** six of six yes/no answers were right, including one planted false claim. These were easy cases, and six are too few to give an accuracy figure.
- **Quota:** a message cost about 0.3 Neurons and a grading about 6.3. Real code changes are longer and will cost more.
- **Limits:** the responses report the Neurons used but no request limit, and ten calls in a row met none. The documented limits were not tested: [300 text requests a minute by default](https://developers.cloudflare.com/workers-ai/platform/limits/), with lower limits for some models, and [10,000 free Neurons a day](https://developers.cloudflare.com/workers-ai/platform/pricing/).

## OpenRouter

- **Limits:** its key endpoint reported 50 free-model requests a day for our account. While we were testing, it also refused a call for passing 20 free requests a minute, and retries counted towards that. Neither figure is in `results.json`.
- **Gemma 4:** the refusal came from a pool shared with other users, not from our own limit, so it may work at another time.
- **Nemotron:** it is a reasoning model, so it needs room to think. In an earlier run, not saved here, a limit of 300 tokens ran out before it wrote any message. With 1,500 it answered every time.
- **Use:** good enough for a small second opinion, but too limited for the main experiment.

## Mistral

Mistral's [docs](https://docs.mistral.ai/admin/billing-usage/usage-limits), read on 24 December 2026, say the free plan has "no API usage", so its keys fail with status 402 until billing is turned on. That rules it out while the project stays on free limits.
