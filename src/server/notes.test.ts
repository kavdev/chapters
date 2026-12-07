import { describe, expect, it } from "vitest"

import { RESOLVED_WORDS, type NoteReply, type ReplyRun } from "../shared/note"

import { repliesWithoutPick, repliesWithoutResolution, repliesWithPick, repliesWithResolution } from "./notes"

const createdAt = "2026-12-01T10:00:00.000Z"
const later = "2026-12-01T11:00:00.000Z"

const ready: ReplyRun = {
    status: "ready",
    error: null,
    writtenBy: "Opus 5.5 · High",
    durationMs: 1,
    costUsd: 0,
    activity: null,
    filesRead: 0,
    lookups: 0,
}

const choiceOfClaude: NoteReply = {
    author: "claude",
    body: "The value is used in two places.",
    createdAt,
    run: ready,
    choice: {
        question: "Where should the constant live?",
        options: [
            { label: "In dates.py", detail: "Next to the helpers that use it." },
            { label: "In settings", detail: "" },
        ],
    },
}

describe("repliesWithPick", () => {
    it("answers Claude's choice with the option's own words", () => {
        expect(repliesWithPick([choiceOfClaude], 1, later)).toEqual([
            choiceOfClaude,
            { author: "reader", body: "In settings", createdAt: later, picked: 1 },
        ])
        expect(repliesWithPick([choiceOfClaude], 0, later).at(-1)?.body).toBe(
            "In dates.py\nNext to the helpers that use it.",
        )
    })

    it("refuses when the last reply is not a written choice of Claude's, or has no such option", () => {
        const answered = repliesWithPick([choiceOfClaude], 0, later)
        const running: NoteReply = { ...choiceOfClaude, run: { ...ready, status: "running" } }
        const noChoice: NoteReply = { ...choiceOfClaude, choice: undefined }

        expect(() => repliesWithPick(answered, 0, later)).toThrow("There is no choice of Claude's to make")
        expect(() => repliesWithPick([running], 0, later)).toThrow("There is no choice of Claude's to make")
        expect(() => repliesWithPick([noChoice], 0, later)).toThrow("There is no choice of Claude's to make")
        expect(() => repliesWithPick([choiceOfClaude], 2, later)).toThrow("Claude's reply has no such option.")
    })
})

describe("repliesWithoutPick", () => {
    const picked = repliesWithPick([choiceOfClaude], 0, later)

    it("takes the last pick back while it has not been sent", () => {
        expect(repliesWithoutPick(picked, null)).toEqual([choiceOfClaude])
        expect(repliesWithoutPick(picked, createdAt)).toEqual([choiceOfClaude])
    })

    it("refuses when the last reply is not a pick, or the pick was sent", () => {
        const inWords: NoteReply = { author: "reader", body: "In dates.py", createdAt: later }

        expect(() => repliesWithoutPick([choiceOfClaude, inWords], null)).toThrow("There is no pick to take back")
        expect(() => repliesWithoutPick(picked, later)).toThrow("That pick has gone to an agent already")
    })
})

describe("repliesWithResolution", () => {
    const statement: NoteReply = { ...choiceOfClaude, choice: undefined }
    const resolved = repliesWithResolution([statement], later)

    it("settles the thread with a reply of the reader's that says so", () => {
        expect(resolved).toEqual([
            statement,
            { author: "reader", body: RESOLVED_WORDS, createdAt: later, resolved: true },
        ])
    })

    it("refuses while a choice of Claude's is not made, and a thread that is resolved already", () => {
        expect(() => repliesWithResolution([choiceOfClaude], later)).toThrow("Claude put a choice under this note")
        expect(() => repliesWithResolution(resolved, later)).toThrow("resolved already")
    })

    it("is taken back while it has not been sent", () => {
        expect(repliesWithoutResolution(resolved, null)).toEqual([statement])
        expect(repliesWithoutResolution(resolved, createdAt)).toEqual([statement])
        expect(() => repliesWithoutResolution(resolved, later)).toThrow("went to an agent as resolved")
        expect(() => repliesWithoutResolution([statement], null)).toThrow("is not resolved")
    })
})
