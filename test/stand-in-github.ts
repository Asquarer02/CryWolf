import { localServer } from "./local-server";

/** File contents by path. */
export type Files = Record<string, string>;
export type Comment = {
  id: number;
  body: string;
  user: { type: "Bot" | "User" };
};

const BOT = { type: "Bot" } as const;
const PULL_REQUEST = 7;

/**
 * A stand-in for GitHub's API: one repo and its pull requests. `main` has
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

  const origin = await localServer(async (request, response) => {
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
    if (route.startsWith(`GET ${repo}/compare/main...`)) {
      return send(200, { merge_base_commit: { sha: "branchpoint" } });
    }
    if (route.startsWith(`GET ${repo}/contents/`)) {
      const path = route.slice(`GET ${repo}/contents/`.length);
      const text = commits[url.searchParams.get("ref") ?? ""]?.[path];
      if (text === undefined) return send(404, { message: "Not Found" });
      if (text.length > 1_000_000) {
        return send(200, { type: "file", encoding: "none", content: "" });
      }
      return send(200, {
        type: "file",
        encoding: "base64",
        content: Buffer.from(text).toString("base64"),
      });
    }
    // Every pull request here shares one list of comments.
    if (/^GET .*\/issues\/\d+\/comments$/.test(route)) {
      const size = Number(url.searchParams.get("per_page") ?? 30);
      const page = Number(url.searchParams.get("page") ?? 1);
      if (page * size < comments.length) {
        url.searchParams.set("page", String(page + 1));
        const next = `http://${request.headers.host}${url.pathname}${url.search}`;
        response.setHeader("link", `<${next}>; rel="next"`);
      }
      return send(200, comments.slice((page - 1) * size, page * size));
    }
    if (/^POST .*\/issues\/\d+\/comments$/.test(route)) {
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

  return {
    requests,
    /** The context the runner gives an action after these files reach a branch. */
    merge(files: Files, branch = "main") {
      const sha = `merge${Object.keys(commits).length}`;
      commits[sha] = files;
      return {
        eventName: "push",
        apiUrl: origin,
        repo: { owner: "ann", repo: "shop" },
        ref: `refs/heads/${branch}`,
        sha,
        payload: { repository: { name: "shop", default_branch: "main" } },
      };
    },
    /** The context of a run that a schedule starts, with these files on `main`. */
    schedule(files: Files) {
      // GitHub promises no payload for a schedule.
      return { ...this.merge(files), eventName: "schedule", payload: {} };
    },
    /** The context the runner gives an action after a push of these files. */
    push(files: Files, { fork = false, number = PULL_REQUEST } = {}) {
      const sha = `push${Object.keys(commits).length}`;
      commits[sha] = files;
      return {
        eventName: "pull_request",
        apiUrl: origin,
        repo: { owner: "ann", repo: "shop" },
        ref: `refs/pull/${number}/merge`,
        sha: "merge-preview",
        payload: {
          pull_request: {
            number,
            head: {
              sha,
              repo: { full_name: fork ? "stranger/shop" : "ann/shop" },
            },
            base: { ref: "main", repo: { full_name: "ann/shop" } },
          },
        },
      };
    },
  };
}
