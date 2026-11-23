import { describe, expect, it } from "vitest"

import type { CommitGuide, CommitSummary, FileChange } from "../shared/review"

import { placeEveryFileOnce, shortenPatch } from "./guides"

function file(path: string): FileChange {
    return { path, previousPath: null, status: "modified", additions: 1, deletions: 0, isBinary: false, diffKey: path }
}

const COMMIT: CommitSummary = {
    sha: "a".repeat(40),
    parentRevision: "b".repeat(40),
    subject: "Changed three files. ENG-1",
    body: "",
    authorName: "Someone",
    authoredAt: "2026-11-22T00:00:00Z",
    isMerge: false,
    files: [file("a.ts"), file("b.ts"), file("c.ts")],
    changeKey: "key",
}

function guide(groups: string[][], calloutPath: string | null = null): CommitGuide {
    return {
        summary: "Summary.",
        callouts: [{ level: "warning", title: "Careful", body: "Because.", path: calloutPath }],
        groups: groups.map((files, position) => ({
            title: `Group ${position + 1}`,
            description: "What changes.",
            attention: "read",
            files,
        })),
    }
}

describe("placeEveryFileOnce", () => {
    it("leaves a guide alone when it places every file once", () => {
        const placed = placeEveryFileOnce(guide([["a.ts"], ["b.ts", "c.ts"]]), COMMIT)

        expect(placed.groups.map((group) => group.files)).toEqual([["a.ts"], ["b.ts", "c.ts"]])
    })

    it("drops invented paths and repeats, and removes a group left empty", () => {
        const placed = placeEveryFileOnce(guide([["a.ts", "made-up.ts"], ["a.ts"], ["b.ts", "c.ts"]]), COMMIT)

        expect(placed.groups.map((group) => group.files)).toEqual([["a.ts"], ["b.ts", "c.ts"]])
    })

    it("puts files the guide left out into a last group, so none goes missing", () => {
        const placed = placeEveryFileOnce(guide([["a.ts"]]), COMMIT)

        expect(placed.groups.at(-1)).toMatchObject({ title: "Other files", files: ["b.ts", "c.ts"] })
    })

    it("turns a callout about a path outside the commit into one about the whole commit", () => {
        expect(placeEveryFileOnce(guide([["a.ts"]], "elsewhere.ts"), COMMIT).callouts[0]?.path).toBeNull()
        expect(placeEveryFileOnce(guide([["a.ts"]], "b.ts"), COMMIT).callouts[0]?.path).toBe("b.ts")
    })
})

describe("shortenPatch", () => {
    it("returns a patch that fits unchanged", () => {
        expect(shortenPatch("diff --git a/a b/a\n+x\n")).toBe("diff --git a/a b/a\n+x\n")
    })

    it("trims the long files of a patch that doesn't fit, and keeps every file's header", () => {
        const long = `diff --git a/long.ts b/long.ts\n${"+line\n".repeat(60_000)}`
        const short = "diff --git a/short.ts b/short.ts\n+one\n"
        const shortened = shortenPatch(long + short)

        expect(shortened.length).toBeLessThan((long + short).length)
        expect(shortened).toContain("diff --git a/long.ts b/long.ts")
        expect(shortened).toContain("left out")
        expect(shortened).toContain(short)
    })
})
