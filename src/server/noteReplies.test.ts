import { describe, expect, it } from "vitest"

import type { NoteReply, ReplyRun } from "../shared/note"
import type { CommitSummary } from "../shared/review"

import { buildReplyPrompt, newWordsSince, readShapedReply, repliesWithReplyStarted } from "./noteReplies"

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

function run(status: ReplyRun["status"]): ReplyRun {
    return {
        status,
        error: status === "failed" ? "Claude Code did not answer." : null,
        writtenBy: "Opus 5.5 · High",
        durationMs: null,
        costUsd: null,
        activity: null,
        filesRead: 0,
        lookups: 0,
    }
}

const first = commit("1111111aaaa", "Moved the date helpers.")
const second = commit("2222222bbbb", "Fixed the end date.")
const base = {
    lookup: "/asks/checkout/.chapters/lookup",
    reviewTitle: "#12 Fixed dates",
    commits: [first, second],
    tickets: [],
    note: "Use a constant.",
}

const createdAt = "2026-12-01T10:00:00.000Z"
const choiceOfClaude: NoteReply = {
    author: "claude",
    body: "The value is used in two places.",
    createdAt,
    run: run("ready"),
    choice: {
        question: "Where should the constant live?",
        options: [
            { label: "In dates.py", detail: "Next to the helpers that use it." },
            { label: "In settings", detail: "So it can be changed per deployment." },
        ],
    },
}
const pick: NoteReply = {
    author: "reader",
    body: "In dates.py\nNext to the helpers that use it.",
    createdAt,
    picked: 0,
}
const fromAgent: NoteReply = { author: "agent", body: "Done in `a1b2c3d`.", createdAt }
const inWords: NoteReply = { author: "reader", body: "Also rename it.", createdAt }

describe("buildReplyPrompt", () => {
    it("says where the note is and ends with its words when nothing was said under it yet", () => {
        const prompt = buildReplyPrompt({
            ...base,
            commit: second,
            path: "jobs/serializers.py",
            lines: { side: "additions", start: 213, end: 213, text: "end = attrs.get('end')" },
            replies: [{ author: "claude", body: "", createdAt, run: run("running") }],
        })

        expect(prompt.startsWith("You are replying to a note from a senior engineer")).toBe(true)
        expect(prompt).toContain("1. `1111111` Moved the date helpers.\n2. `2222222` Fixed the end date.")
        expect(prompt).toContain(
            "Their note is on line 213 of `jobs/serializers.py`, on the side of the diff the chapter adds",
        )
        expect(prompt).toContain("- A paragraph has three sentences at most.")
        expect(prompt).not.toContain("# Said under it so far")
        expect(prompt.endsWith("# The note\n\nUse a constant.")).toBe(true)
    })

    it("says so when the note is on a whole file or the chapter", () => {
        const onFile = buildReplyPrompt({ ...base, commit: first, path: "dates.py", lines: null, replies: [] })
        const onChapter = buildReplyPrompt({ ...base, commit: first, path: null, lines: null, replies: [] })

        expect(onFile).toContain("Their note is on the file `dates.py`.")
        expect(onChapter).toContain("Their note is on the chapter as a whole.")
    })

    it("tells everything said under the note in order, and leaves out Claude's replies that were not written", () => {
        const failed: NoteReply = { author: "claude", body: "", createdAt, run: run("failed") }
        const running: NoteReply = { author: "claude", body: "", createdAt, run: run("running") }
        const prompt = buildReplyPrompt({
            ...base,
            commit: first,
            path: null,
            lines: null,
            replies: [failed, choiceOfClaude, pick, fromAgent, inWords, running],
        })

        expect(
            prompt.endsWith(
                [
                    "# Said under it so far",
                    "Claude:\nThe value is used in two places.\n\nWhere should the constant live?\n1. In dates.py: Next to the helpers that use it.\n2. In settings: So it can be changed per deployment.",
                    "The reader picked option 1:\nIn dates.py\nNext to the helpers that use it.",
                    "An agent that works on the branch:\nDone in `a1b2c3d`.",
                    "The reader:\nAlso rename it.",
                ].join("\n\n"),
            ),
        ).toBe(true)
    })
})

describe("newWordsSince", () => {
    it("tells only what was said after Claude's last reply", () => {
        const earlier: NoteReply = { ...choiceOfClaude, choice: undefined, body: "Agreed." }
        const replies = [earlier, inWords, choiceOfClaude, pick, fromAgent]

        expect(newWordsSince(replies)).toBe(
            "The reader picked option 1:\nIn dates.py\nNext to the helpers that use it.\n\nAn agent that works on the branch:\nDone in `a1b2c3d`.",
        )
    })

    it("asks for a reply to the note as it stands when nothing was said since", () => {
        const running: NoteReply = { author: "claude", body: "", createdAt, run: run("running") }

        expect(newWordsSince([choiceOfClaude, running])).toBe("Reply to the note as it stands now.")
    })
})

describe("readShapedReply", () => {
    it("keeps the words and the choice, trimmed", () => {
        const shaped = readShapedReply(
            {
                reply: "  It is used twice.  ",
                question: " Where? ",
                options: [
                    { label: " Here ", detail: " In dates.py. " },
                    { label: "There", detail: "In settings." },
                ],
            },
            "",
        )

        expect(shaped).toEqual({
            body: "It is used twice.",
            choice: {
                question: "Where?",
                options: [
                    { label: "Here", detail: "In dates.py." },
                    { label: "There", detail: "In settings." },
                ],
            },
        })
    })

    it("drops options without a label and keeps four at most", () => {
        const options = ["One", " ", "Two", "Three", "Four", "Five"].map((label) => ({ label, detail: "" }))
        const shaped = readShapedReply({ reply: "Several ways.", question: "Which?", options }, "")

        expect(shaped.choice?.options.map((option) => option.label)).toEqual(["One", "Two", "Three", "Four"])
    })

    it("puts a choice without a question as which way forward", () => {
        const options = [
            { label: "Keep it", detail: "" },
            { label: "Drop it", detail: "" },
        ]

        expect(readShapedReply({ reply: "Either works.", question: null, options }, "").choice?.question).toBe(
            "Which way forward?",
        )
    })

    it("says a question without two options in the words, as their last paragraph", () => {
        const shaped = readShapedReply(
            { reply: "It is used twice.", question: "Should it move?", options: [{ label: "Move it", detail: "" }] },
            "",
        )

        expect(shaped).toEqual({ body: "It is used twice.\n\nShould it move?", choice: null })
    })

    it("lists what a paragraph says past its third sentence", () => {
        const reply = "Yes. It is read twice. Both are renders. So it goes stale."

        expect(readShapedReply({ reply, question: null, options: [] }, "").body).toBe(
            "Yes.\n\n- It is read twice.\n- Both are renders.\n- So it goes stale.",
        )
        expect(readShapedReply(null, reply).body).toBe(
            "Yes.\n\n- It is read twice.\n- Both are renders.\n- So it goes stale.",
        )
    })

    it("takes the text when the reply is not in the shape, and fails on an empty one", () => {
        expect(readShapedReply(null, " Agreed. ")).toEqual({ body: "Agreed.", choice: null })
        expect(readShapedReply({ reply: 3 }, "Agreed.")).toEqual({ body: "Agreed.", choice: null })
        expect(() => readShapedReply(null, " ")).toThrow("Claude Code returned an empty reply.")
        expect(() => readShapedReply({ reply: " ", question: null, options: [] }, "")).toThrow(
            "Claude Code returned an empty reply.",
        )
    })
})

describe("repliesWithReplyStarted", () => {
    const started: NoteReply = { author: "claude", body: "", createdAt, run: run("running") }

    it("replaces a reply of Claude's that failed last, and keeps one that failed earlier", () => {
        const failed: NoteReply = { author: "claude", body: "", createdAt, run: run("failed") }

        expect(repliesWithReplyStarted([inWords, failed], started)).toEqual([inWords, started])
        expect(repliesWithReplyStarted([failed, inWords], started)).toEqual([failed, inWords, started])
    })

    it("refuses while Claude is replying already", () => {
        expect(() => repliesWithReplyStarted([started, fromAgent], started)).toThrow(
            "Claude is already replying under this note.",
        )
    })
})
