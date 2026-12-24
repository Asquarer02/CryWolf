import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach } from "vitest";

/** File contents by path. */
export type Files = Record<string, string>;
export type Comment = {
  id: number;
  body: string;
  user: { type: "Bot" | "User" };
};

const BOT = { type: "Bot" } as const;
const PULL_REQUEST = 7;

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

/**
 * A stand-in for GitHub's API: one repo with one pull request. `main` has
 * moved on since the pull request branched off, as it often has in real use.
 */
export async function standInGitHub(
  branchedFrom: Files,
  { comments, canComment }: { comments: Comment[]; canComment: boolean },
) {
  const commits: Record<string, Files> = {
    branchpoint: branchedFrom,
    maintip: { ...branchedFrom, "prompts/commit.md": "Changed on main" },
  };
  const requests: string[] = [];

  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const sent = raw ? JSON.parse(raw) : undefined;
    const url = new URL(request.url ?? "", "http://github");
    const route = `${request.method} ${decodeURIComponent(url.pathname)}`;
    requests.push(route);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const repo = "/repos/ann/shop";

    if (!canComment && route.includes("/comments")) {
      return send(403, { message: "Resource not accessible by integration" });
    }
    if (route.startsWith(`GET ${repo}/compare/maintip...`)) {
      return send(200, { merge_base_commit: { sha: "branchpoint" } });
    }
    if (route.startsWith(`GET ${repo}/contents/`)) {
      const path = route.slice(`GET ${repo}/contents/`.length);
      const text = commits[url.searchParams.get("ref") ?? ""]?.[path];
      if (text === undefined) return send(404, { message: "Not Found" });
      return send(200, {
        type: "file",
        encoding: "base64",
        content: Buffer.from(text).toString("base64"),
      });
    }
    if (route === `GET ${repo}/issues/${PULL_REQUEST}/comments`) {
      const size = Number(url.searchParams.get("per_page") ?? 30);
      const page = Number(url.searchParams.get("page") ?? 1);
      if (page * size < comments.length) {
        url.searchParams.set("page", String(page + 1));
        const next = `http://${request.headers.host}${url.pathname}${url.search}`;
        response.setHeader("link", `<${next}>; rel="next"`);
      }
      return send(200, comments.slice((page - 1) * size, page * size));
    }
    if (route === `POST ${repo}/issues/${PULL_REQUEST}/comments`) {
      const comment = {
        id: 1000 + comments.length,
        body: sent.body,
        user: BOT,
      };
      comments.push(comment);
      return send(201, comment);
    }
    const edited = comments.find(
      ({ id }) => route === `PATCH ${repo}/issues/comments/${id}`,
    );
    if (edited) {
      edited.body = sent.body;
      return send(200, edited);
    }
    send(404, { message: `The stand-in has no ${route}` });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closers.push(() => server.close());

  return {
    requests,
    /** The context the runner gives an action after a push of these files. */
    push(files: Files, { fork = false } = {}) {
      const sha = `push${Object.keys(commits).length}`;
      commits[sha] = files;
      return {
        eventName: "pull_request",
        apiUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        repo: { owner: "ann", repo: "shop" },
        payload: {
          pull_request: {
            number: PULL_REQUEST,
            head: {
              sha,
              repo: { full_name: fork ? "stranger/shop" : "ann/shop" },
            },
            base: { sha: "maintip", repo: { full_name: "ann/shop" } },
          },
        },
      };
    },
  };
}
