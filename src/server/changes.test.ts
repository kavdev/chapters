import { describe, expect, it } from "vitest"

import type { Note } from "../shared/note"
import type { CommitSummary } from "../shared/review"

import {
    buildChangePrompt,
    changeClaudeArgs,
    instructionsWithin,
    changedChaptersNotice,
    keepsChapters,
    moveCommand,
    pathsOfStatus,
    pushArguments,
    pushGuardEnvironment,
    readChangeAnswer,
    remotesOfSettings,
} from "./changes"

function commit(sha: string, subject: string): CommitSummary {
    return {
        sha,
        parentRevision: "parent",
        subject,
        body: "",
        authorName: "Someone",
        authoredAt: "2026-12-01T00:00:00Z",
        isMerge: false,
        files: [],
        changeKey: `key of ${sha}`,
    }
}

function note(id: string, on: CommitSummary, body: string): Note {
    return {
        id,
        commit: { changeKey: on.changeKey, subject: on.subject, sha: on.sha },
        path: "dates.py",
        lines: null,
        kind: "note",
        body,
        exchanges: [],
        replies: [],
        isCommitRewritten: false,
        sentAt: null,
        createdAt: "2026-12-01T10:00:00.000Z",
    }
}

const first = commit("1111111aaaa", "Moved the date helpers.")
const second = commit("2222222bbbb", "Fixed the end date.")
const mergeBaseSha = "0000000cccccccccccccccccccccccccccccccc"
const context = {
    instructions: "Run `make check` before committing.",
    reviewTitle: "#12 Fixed dates",
    commits: [first, second],
    mergeBaseSha,
    notes: [note("aaaa000011112222", second, "Use a constant.")],
}

describe("pushGuardEnvironment", () => {
    const refusedForPush = "url.chapters-does-not-push://refused/.pushInsteadOf"
    const starts = ["/", "https://", "http://", "ssh://", "git@", "git://", "file://"]

    it("sends every push to an address nothing answers, and gives gh no login", () => {
        const environment = pushGuardEnvironment([])

        expect(environment.GIT_CONFIG_COUNT).toBe("7")
        for (const [position, start] of starts.entries()) {
            expect(environment[`GIT_CONFIG_KEY_${position}`]).toBe(refusedForPush)
            expect(environment[`GIT_CONFIG_VALUE_${position}`]).toBe(start)
        }
        for (const token of ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"]) {
            expect(environment[token]).toBe("chapters-does-not-use-github")
        }
        expect(Object.keys(environment)).toHaveLength(1 + 2 * starts.length + 4)
    })

    it("refuses each remote's own address by name, and a push address of its own outright", () => {
        const environment = pushGuardEnvironment([
            { name: "origin", urls: ["gh:acme/shop"], pushUrls: [] },
            { name: "mirror", urls: ["https://example.com/shop.git"], pushUrls: ["git@example.com:shop.git", ""] },
        ])
        const added = [7, 8, 9].map((position) => [
            environment[`GIT_CONFIG_KEY_${position}`],
            environment[`GIT_CONFIG_VALUE_${position}`],
        ])

        expect(environment.GIT_CONFIG_COUNT).toBe("10")
        expect(added).toEqual([
            [refusedForPush, "gh:acme/shop"],
            [refusedForPush, "https://example.com/shop.git"],
            ["url.chapters-does-not-push://refused/.insteadOf", "git@example.com:shop.git"],
        ])
    })
})

describe("remotesOfSettings", () => {
    it("reads each remote's addresses, a name with a dot in it among them", () => {
        const output = [
            "remote.origin.url\ngit@github.com:acme/shop.git",
            "remote.origin.pushurl\ngit@github.com:acme/shop-mirror.git",
            "remote.the.mirror.url\nhttps://example.com/shop.git",
            "",
        ].join("\0")

        expect(remotesOfSettings(output)).toEqual([
            {
                name: "origin",
                urls: ["git@github.com:acme/shop.git"],
                pushUrls: ["git@github.com:acme/shop-mirror.git"],
            },
            { name: "the.mirror", urls: ["https://example.com/shop.git"], pushUrls: [] },
        ])
        expect(remotesOfSettings("")).toEqual([])
    })
})

describe("changeClaudeArgs", () => {
    it("allows every tool without asking but a push and gh, and loads none of the user's settings", () => {
        expect(changeClaudeArgs("opus-5.5", "xhigh")).toEqual([
            "--model",
            "claude-opus-5-5",
            "--effort",
            "xhigh",
            "--permission-mode",
            "bypassPermissions",
            "--disallowedTools",
            "Bash(git push:*)",
            "Bash(gh:*)",
            "--strict-mcp-config",
            "--setting-sources",
            "",
        ])
    })
})

describe("buildChangePrompt", () => {
    it("asks for new commits, and ends with the review and the notes under their chapters", () => {
        const prompt = buildChangePrompt({ ...context, mode: "commits" })

        expect(prompt.startsWith("You are making the changes a senior engineer decided on")).toBe(true)
        expect(prompt).toContain("How the changes land: as new commits.")
        expect(prompt).not.toContain("--autosquash")
        expect(prompt).toContain("# The repository's instructions\n\nRun `make check` before committing.")
        expect(prompt).toContain(
            "# The review\n\n#12 Fixed dates\n\n1. `1111111` Moved the date helpers.\n2. `2222222` Fixed the end date.\n\nThe branch starts from `0000000`.",
        )
        expect(
            prompt.endsWith(
                "# The notes\n\n## Chapter 2: Fixed the end date. (`2222222`)\n\n- `dates.py` [note aaaa000011112222]\n  Use a constant.",
            ),
        ).toBe(true)
    })

    it("asks for each change in its chapter, folded in onto the full merge base", () => {
        const prompt = buildChangePrompt({ ...context, mode: "fold" })

        expect(prompt).toContain("How the changes land: each in its chapter.")
        expect(prompt).toContain("`git commit --fixup=<that SHA>`")
        expect(prompt).toContain(`\`GIT_SEQUENCE_EDITOR=true git rebase --interactive --autosquash ${mergeBaseSha}\``)
        expect(prompt).not.toContain("How the changes land: as new commits.")
    })

    it("folds from the first commit in a review from the root, and keeps a branch's merges", () => {
        const fromRoot = buildChangePrompt({ ...context, mode: "fold", mergeBaseSha: null })
        const merge = { ...commit("3333333dddd", "Merged main."), isMerge: true }
        const withMerge = buildChangePrompt({ ...context, mode: "fold", commits: [first, second, merge] })

        expect(fromRoot).toContain("`GIT_SEQUENCE_EDITOR=true git rebase --interactive --autosquash --root`")
        expect(fromRoot).toContain("The branch is reviewed from the repository's first commit.")
        expect(withMerge).toContain(
            `\`GIT_SEQUENCE_EDITOR=true git rebase --interactive --autosquash --rebase-merges ${mergeBaseSha}\``,
        )
    })

    it("says so when the repository has no CLAUDE.md", () => {
        const prompt = buildChangePrompt({ ...context, mode: "commits", instructions: null })

        expect(prompt).toContain("# The repository's instructions\n\nThe repository has no CLAUDE.md.")
    })
})

describe("keepsChapters", () => {
    it("holds while every chapter is there under its subject, in order, whatever follows", () => {
        expect(keepsChapters(["One.", "Two."], ["One.", "Two."])).toBe(true)
        expect(keepsChapters(["One.", "Two."], ["One.", "Two.", "Three."])).toBe(true)
        expect(keepsChapters([], [])).toBe(true)
    })

    it("fails for a chapter that was dropped, moved or renamed", () => {
        expect(keepsChapters(["One.", "Two."], ["One."])).toBe(false)
        expect(keepsChapters(["One.", "Two."], ["Two.", "One."])).toBe(false)
        expect(keepsChapters(["One.", "Two."], ["One.", "Second."])).toBe(false)
    })
})

describe("changedChaptersNotice", () => {
    it("says nothing while the branch keeps its chapters", () => {
        expect(changedChaptersNotice(["One.", "Two."], ["One.", "Two.", "Three."])).toBeNull()
    })

    it("names the chapters no longer there and the count, when a note had them split or renamed", () => {
        const notice = changedChaptersNotice(["One.", "Two."], ["One.", "Two a.", "Two b."])

        expect(notice).toContain("The branch had 2 chapters and now has 3.")
        expect(notice).toContain("- Two.")
        expect(notice).not.toContain("- One.")
    })
})

describe("instructionsWithin", () => {
    it("keeps short instructions whole, and cuts long ones with where the rest is", () => {
        const long = "x".repeat(60_001)

        expect(instructionsWithin("Short.", "CLAUDE.md")).toBe("Short.")
        expect(instructionsWithin(long, ".claude/CLAUDE.md")).toBe(
            `${"x".repeat(60_000)}\n\n(The instructions go on in \`.claude/CLAUDE.md\`. Read the rest there.)`,
        )
    })
})

describe("readChangeAnswer", () => {
    it("keeps Claude's answer for each note given, trimmed, and drops the others", () => {
        const { summary, answers } = readChangeAnswer(
            {
                summary: " - Added `a1b2c3d`. ",
                notes: [
                    { id: "one", done: true, reply: " Done in `a1b2c3d`. " },
                    { id: "[note two]", done: false, reply: "The constant is used elsewhere." },
                    { id: "three", done: true, reply: "Not given." },
                ],
            },
            ["one", "two"],
        )

        expect(summary).toBe("- Added `a1b2c3d`.")
        expect([...answers.entries()]).toEqual([
            ["one", { isDone: true, reply: "Done in `a1b2c3d`." }],
            ["two", { isDone: false, reply: "The constant is used elsewhere." }],
        ])
    })

    it("says a note Claude left out, or gave no words, was not done", () => {
        const { answers } = readChangeAnswer({ summary: "", notes: [{ id: "one", done: true, reply: " " }] }, [
            "one",
            "two",
        ])
        const noAnswer = {
            isDone: false,
            reply: "Claude gave no answer for this note. See what it says about the changes as a whole.",
        }

        expect(answers.get("one")).toEqual(noAnswer)
        expect(answers.get("two")).toEqual(noAnswer)
    })

    it("lists what a paragraph says past its third sentence", () => {
        const reply = "Done. It is read twice. Both are renders. So it goes stale."

        expect(readChangeAnswer({ summary: "", notes: [{ id: "one", done: true, reply }] }, ["one"]).answers).toEqual(
            new Map([
                [
                    "one",
                    { isDone: true, reply: "Done.\n\n- It is read twice.\n- Both are renders.\n- So it goes stale." },
                ],
            ]),
        )
    })

    it("fails when Claude Code returned no answer in the shape", () => {
        expect(() => readChangeAnswer(null, ["one"])).toThrow("Claude Code returned no answer about the changes.")
        expect(() => readChangeAnswer({ summary: "Done." }, ["one"])).toThrow(
            "Claude Code returned no answer about the changes.",
        )
    })
})

describe("pushArguments", () => {
    it("pushes the head to the branch only while the branch is where the changes started", () => {
        expect(pushArguments({ branch: "fix/dates", headSha: "bbbb", startSha: "aaaa" })).toEqual([
            "push",
            "--force-with-lease=refs/heads/fix/dates:aaaa",
            "origin",
            "bbbb:refs/heads/fix/dates",
        ])
    })
})

describe("moveCommand", () => {
    const move = { branch: "fix/dates", headSha: "bbbb", mainCheckout: "/code/app" }

    it("moves a checked-out branch in its checkout, forward or with reset --keep", () => {
        expect(moveCommand({ ...move, checkedOutAt: "/code/app-dates", isFastForward: true })).toBe(
            "git -C /code/app-dates merge --ff-only bbbb",
        )
        expect(moveCommand({ ...move, checkedOutAt: "/code/app-dates", isFastForward: false })).toBe(
            "git -C /code/app-dates reset --keep bbbb",
        )
    })

    it("moves a branch checked out nowhere from the main checkout", () => {
        expect(moveCommand({ ...move, checkedOutAt: null, isFastForward: false })).toBe(
            "git -C /code/app branch --force fix/dates bbbb",
        )
    })

    it("puts a path the shell would split in single quotes", () => {
        expect(moveCommand({ ...move, checkedOutAt: "/code/the team's app", isFastForward: true })).toBe(
            "git -C '/code/the team'\\''s app' merge --ff-only bbbb",
        )
    })
})

describe("pathsOfStatus", () => {
    it("lists each file changed and not committed, by its path now", () => {
        expect(pathsOfStatus(" M dates.py\n?? notes.txt\nR  old.py -> new.py\n")).toEqual([
            "dates.py",
            "notes.txt",
            "new.py",
        ])
        expect(pathsOfStatus("")).toEqual([])
    })
})
