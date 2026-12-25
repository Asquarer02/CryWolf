# What the noise test found

Run on 24 December 2026. The results come from [note.md](note.md), which the command builds from [results.json](results.json). Numbers from elsewhere say so.

**Scores vary a lot, so the project's angle holds.** One commit message prompt ran 10 times on the same 10 cases. Nothing changed between runs, yet the pass rate moved between 10% and 60%, and 9 of the 10 cases passed in some runs and failed in others.

A simple check would often have blamed the prompt:

| Runs per case | "Fail on any drop" | "Fail on a 5-point drop" |
| ------------- | ------------------ | ------------------------ |
| 1             | 41.1%              | 41.1%                    |
| 3             | 45.5%              | 36.7%                    |

These are shares of all comparisons between the prompt and itself, so every one is a false alarm. The most they could reach is 50%, because gains are as likely as drops. With one run per case, 10 cases can only move in steps of 10 points, so both checks give the same result.

The rule was committed before the first real run: 10% or more on the bottom right figure means scores vary, 5% or less means they barely vary. The result is not borderline. Leaving out the last run, which had the lowest score, still gives 31.7%.

## What it depends on

- **The prompt passes only 45% of the time.** Scores move most around 50%. A prompt that nearly always passes would vary less.
- **Ten cases is few.** In a rough simulation, 60 cases with these same pass rates and 3 runs each still gave about 16% false alarms on a 5-point drop. That figure is not in `results.json`.
- **The variation comes from the writer and the grader together.** The grader was `gpt-oss-20b`. CryWolf's own runs have since moved to Gemma 4, and the grading instructions have been reworded. That old grader was never checked against people; [Part A](../grader-test/README.md) checks the new one. It gave opposite results to identical text in one of the two cases where a message came up twice.
- **The comparisons share the same 10 runs**, so the rates are estimates for this prompt and these cases, not general facts.

## Cost

| Step                    | Neurons | Tokens in | Tokens out |
| ----------------------- | ------- | --------- | ---------- |
| Writing one message     | 0.85    | 307       | 37         |
| Grading it, 3 questions | 16.57   | 449       | 308        |

The grader here is `gpt-oss-20b`. The whole test used 1,742 Neurons. At the same rate, the main experiment's 1,440 messages and gradings would need about 25,100, not the 48,000 estimated in the spec. That is three days of Cloudflare's free 10,000 a day, if its code changes are about as long as these. The grader takes 95% of it, mostly for reasoning before it answers.

## How it works

`npm run noise-test` needs `labelled.json` from [`npm run study-data`](../study-data/README.md) and the Cloudflare variables in [CONTRIBUTING.md](../../CONTRIBUTING.md). If the study data is in another folder, add `-- --folder <folder>`.

- **Cases:** 10 commits with code changes of up to 1,500 characters. They come from the study's 100 commits for improving the wording, so the final test's commits stay unseen. We save their hashes but not their code changes, because of the [data's licences](../study-data/README.md#licences). A generated message can still quote a few words of a change.
- **Passing:** the grader answers three yes/no questions, and a message passes only if all three get a yes.
- **Fresh answers:** every run asks the model again. Nothing is reused.
- **Resuming:** each answer is saved as it arrives. The command stops at the first call that still fails after retries, or whose grading can't be read; start it again to continue. It also stops at 3,000 Neurons in total, counting earlier starts, until the limit in `main.ts` is raised. Once finished, it only rebuilds the note and makes no calls.
