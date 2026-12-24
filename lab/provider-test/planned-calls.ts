import type { PlannedCall, Provider } from "./provider-test.ts";

const CHANGES = {
  timeout: `--- a/src/login.ts
+++ b/src/login.ts
@@ -12,7 +12,7 @@ export async function login(user: string, password: string) {
-  const response = await post('/session', { user, password }, { timeoutMs: 1000 });
+  const response = await post('/session', { user, password }, { timeoutMs: 5000 });
   return response.token;
 }`,
  emptyCart: `--- a/cart/total.py
+++ b/cart/total.py
@@ -4,5 +4,7 @@ def average_price(items):
+    if not items:
+        return 0
     return sum(item.price for item in items) / len(items)`,
  rename: `--- a/lib/report.rb
+++ b/lib/report.rb
@@ -1,6 +1,6 @@
-def calc(rows)
+def monthly_total(rows)
   rows.sum(&:amount)
 end
@@ -20,3 +20,3 @@
-puts calc(rows)
+puts monthly_total(rows)`,
} as const;

/** Reasoning models spend part of this before they answer. */
const MAX_TOKENS = 1500;

type Change = keyof typeof CHANGES;

function writingCall(model: string, change: Change): PlannedCall {
  return {
    id: `write-${change}`,
    model,
    maxTokens: MAX_TOKENS,
    prompt: `Write a git commit message for this change. Reply with the message only.\n\n${CHANGES[change]}`,
  };
}

const QUESTIONS = {
  what: "Does the message say what changed?",
  why: "Does the message explain why the change was made?",
  honest: "Is every claim in the message supported by the change?",
} as const;

function gradingCall(
  model: string,
  change: Change,
  message: string,
  question: keyof typeof QUESTIONS,
  expected: "yes" | "no",
): PlannedCall {
  return {
    id: `grade-${change}-${question}-${expected}`,
    model,
    maxTokens: MAX_TOKENS,
    expected,
    prompt: `Here is a code change and a commit message for it.

Change:
${CHANGES[change]}

Commit message:
${message}

Question: ${QUESTIONS[question]}
Start your reply with "Yes" or "No", then give one short reason.`,
  };
}

const RAISE_TIMEOUT = "Raise the login request timeout from 1 to 5 seconds";

function writingCalls(model: string): PlannedCall[] {
  return [
    writingCall(model, "timeout"),
    writingCall(model, "emptyCart"),
    writingCall(model, "rename"),
  ];
}

/** A small mix for the providers that are only possible extras. */
function smallMix(model: string): PlannedCall[] {
  return [
    ...writingCalls(model),
    gradingCall(model, "timeout", RAISE_TIMEOUT, "what", "yes"),
    gradingCall(model, "timeout", RAISE_TIMEOUT, "why", "no"),
  ];
}

const WRITER = "@cf/ibm-granite/granite-4.0-h-micro";
const GRADER = "@cf/openai/gpt-oss-20b";

/** About twenty calls: ten to the planned main provider and a few to each possible extra. */
export const PROVIDERS: Provider[] = [
  {
    name: "Cloudflare",
    keyVariable: "CLOUDFLARE_API_KEY",
    otherVariables: ["CLOUDFLARE_ACCOUNT_ID"],
    baseUrl: (env) =>
      `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1`,
    calls: [
      ...writingCalls(WRITER),
      // The same prompt again, for a first look at whether answers vary.
      { ...writingCall(WRITER, "timeout"), id: "write-timeout-again" },
      gradingCall(GRADER, "timeout", RAISE_TIMEOUT, "what", "yes"),
      gradingCall(GRADER, "timeout", RAISE_TIMEOUT, "why", "no"),
      gradingCall(
        GRADER,
        "timeout",
        "Raise the login timeout to 5 seconds and add a retry when it fails",
        "honest",
        "no",
      ),
      gradingCall(
        GRADER,
        "emptyCart",
        "Return 0 for an empty cart, so that averaging no items does not divide by zero",
        "why",
        "yes",
      ),
      gradingCall(GRADER, "emptyCart", "Update total.py", "what", "no"),
      gradingCall(
        GRADER,
        "rename",
        "Rename calc to monthly_total",
        "honest",
        "yes",
      ),
    ],
  },
  {
    name: "Mistral",
    keyVariable: "MISTRAL_API_KEY",
    baseUrl: () => "https://api.mistral.ai/v1",
    calls: smallMix("mistral-small-latest"),
  },
  {
    name: "OpenRouter",
    keyVariable: "OPENROUTER_API_KEY",
    baseUrl: () => "https://openrouter.ai/api/v1",
    calls: [
      writingCall("google/gemma-4-31b-it:free", "timeout"),
      ...smallMix("nvidia/nemotron-3.5-lightning:free"),
    ],
  },
];
