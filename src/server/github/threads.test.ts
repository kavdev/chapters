import { describe, expect, it } from "vitest"

import { threadOf } from "./threads"

describe("threadOf", () => {
    const raw = {
        id: "T1",
        isResolved: true,
        isOutdated: true,
        path: "app.env",
        line: null,
        originalLine: 50,
        startLine: null,
        originalStartLine: 49,
        diffSide: "RIGHT" as const,
        viewerCanReply: true,
        viewerCanResolve: false,
        viewerCanUnresolve: true,
        resolvedBy: { login: "bo" },
        comments: {
            nodes: [
                {
                    id: "C1",
                    body: "Needs a value.",
                    createdAt: "2026-07-31T19:56:29Z",
                    url: "https://github.com/acme/app/pull/12#discussion_r1",
                    diffHunk: '@@ -47,3 +47,5 @@\n NAME="app"\n-OLD=""\n+KEY=""\n+ID=""',
                    author: { login: "bo" },
                    pullRequestReview: { state: "PENDING" },
                },
            ],
        },
    }

    it("takes the line the thread was on when GitHub has lost it, and the code from the comment's hunk", () => {
        const thread = threadOf(raw, "https://github.com/acme/app/pull/12")

        expect(thread).toMatchObject({
            side: "additions",
            line: 50,
            size: 2,
            code: 'KEY=""\nID=""',
            lead: ['NAME="app"', 'KEY=""', 'ID=""'],
            resolvedBy: "bo",
            canReply: true,
            canResolve: false,
            canReopen: true,
            url: "https://github.com/acme/app/pull/12#discussion_r1",
        })
        expect(thread.comments[0]).toMatchObject({ author: "bo", isPending: true })
    })

    it("is on the old side for a thread on a removed line, and falls back to the pull request's address", () => {
        const thread = threadOf(
            { ...raw, diffSide: "LEFT", originalStartLine: null, comments: { nodes: [] } },
            "https://github.com/acme/app/pull/12",
        )

        expect(thread).toMatchObject({
            side: "deletions",
            size: 1,
            code: "",
            lead: [],
            url: "https://github.com/acme/app/pull/12",
        })
    })
})
