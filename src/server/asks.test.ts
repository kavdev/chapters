import { describe, expect, it } from "vitest"

import type { PullRequestOverview } from "../shared/pullRequest"
import type { CommitSummary } from "../shared/review"

import { buildAskPrompt, describeConversation } from "./asks"

function commit(sha: string, subject: string): CommitSummary {
    return {
        sha,
        parentRevision: "parent",
        subject,
        body: "",
        authorName: "Someone",
        authoredAt: "2026-11-22T00:00:00Z",
        isMerge: false,
        files: [],
        changeKey: sha,
    }
}

const first = commit("1111111aaaa", "Moved the date helpers.")
const second = commit("2222222bbbb", "Fixed the end date.")
const base = {
    lookup: "/asks/checkout/.chapters/lookup",
    reviewTitle: "#12 Fixed dates",
    commits: [first, second],
    tickets: [],
    earlier: [],
}

describe("buildAskPrompt", () => {
    it("lists every chapter, says which one the reader is on, and shows the lines and the question", () => {
        const prompt = buildAskPrompt({
            ...base,
            commit: second,
            path: "jobs/serializers.py",
            lines: { side: "additions", start: 213, end: 214, text: "end = attrs.get('end')\nreturn end" },
            question: "Why midnight?",
        })

        expect(prompt).toContain("1. `1111111` Moved the date helpers.\n2. `2222222` Fixed the end date.")
        expect(prompt).toContain("Chapter 2. `2222222` Fixed the end date.")
        expect(prompt).toContain("lines 213 to 214 of `jobs/serializers.py`, on the side of the diff the chapter adds")
        expect(prompt).toContain("end = attrs.get('end')\nreturn end")
        expect(prompt.endsWith("# The question\n\nWhy midnight?")).toBe(true)
    })

    it("says so when the question is about a whole file or the chapter", () => {
        const onFile = buildAskPrompt({ ...base, commit: first, path: "dates.py", lines: null, question: "?" })
        const onChapter = buildAskPrompt({ ...base, commit: first, path: null, lines: null, question: "?" })

        expect(onFile).toContain("They are asking about the file `dates.py`.")
        expect(onChapter).toContain("They are asking about the chapter as a whole.")
    })

    it("repeats what was asked before when the session that held it is gone", () => {
        const earlier = [
            {
                question: "Why midnight?",
                status: "ready" as const,
                answer: "Because of the nightly job.",
                error: null,
                writtenBy: "Opus 5.5 · High",
                durationMs: 1,
                costUsd: 0,
                activity: null,
                filesRead: 0,
                lookups: 0,
            },
        ]
        const prompt = buildAskPrompt({ ...base, earlier, commit: first, path: null, lines: null, question: "And?" })

        expect(prompt).toContain("Question: Why midnight?\n\nAnswer: Because of the nightly job.")
    })

    it("lists the chapter's tickets by the files they are in, and tells what can be looked up", () => {
        const prompt = buildAskPrompt({
            ...base,
            tickets: ["ENG-1: Fix the end date"],
            commit: second,
            path: null,
            lines: null,
            question: "?",
        })

        expect(prompt).toContain(
            "# The chapter's tickets\n\n- ENG-1: Fix the end date\n\nEach is in `.chapters/tickets/` in full.",
        )
        // By its full path, the only one Claude may run.
        expect(prompt).toContain("`/asks/checkout/.chapters/lookup ticket <ID>`")
        expect(prompt).toContain("`/asks/checkout/.chapters/lookup git <command> ...`")
    })
})

describe("describeConversation", () => {
    it("writes out the description and what was said, and leaves an empty comment out", () => {
        const text = describeConversation({
            number: 12,
            title: "Fixed dates",
            url: "https://github.com/acme/app/pull/12",
            isDraft: false,
            state: "open",
            author: "ada",
            headBranch: "fix/dates",
            baseBranch: "main",
            body: "Ends at midnight.",
            conversation: [
                {
                    author: "bo",
                    isBot: false,
                    body: "Why midnight?",
                    createdAt: "2026-11-20T10:00:00Z",
                    url: null,
                    verdict: null,
                },
                {
                    author: "cy",
                    isBot: false,
                    body: "",
                    createdAt: "2026-11-21T10:00:00Z",
                    url: null,
                    verdict: "approved",
                },
                { author: "di", isBot: false, body: " ", createdAt: "2026-11-22T10:00:00Z", url: null, verdict: null },
            ],
        } as unknown as PullRequestOverview)

        expect(text).toContain("# #12 Fixed dates")
        expect(text).toContain("Branches: fix/dates into main")
        expect(text).toContain("## Description\n\nEnds at midnight.")
        expect(text).toContain("### bo, 2026-11-20\n\nWhy midnight?")
        expect(text).toContain("### cy (approved), 2026-11-21")
        expect(text).not.toContain("### di")
    })
})
