import { describe, expect, it } from "vitest"

import {
    describeFileChanges,
    parseNameStatus,
    pathOfSection,
    splitPatchByFile,
    summarizeSection,
    type NameStatusEntry,
} from "./patch"

const MODIFIED: NameStatusEntry = { status: "modified", path: "greetings.py", previousPath: null }

/** One file's section of a patch, with its hunk at the given line and the given lines of context around it. */
function section(hunkStart: number, contextBefore: string, changedLines: string[]): string {
    return [
        "diff --git a/greetings.py b/greetings.py",
        "index 1111111..2222222 100644",
        "--- a/greetings.py",
        "+++ b/greetings.py",
        `@@ -${hunkStart},3 +${hunkStart},3 @@`,
        ` ${contextBefore}`,
        ...changedLines,
        " ",
        "",
    ].join("\n")
}

describe("parseNameStatus", () => {
    it("reads one path for a plain change and two for a rename", () => {
        const output = ["M", "src/a.ts", "R087", "src/old.ts", "src/new.ts", "A", "with space.txt", ""].join("\0")

        expect(parseNameStatus(output)).toEqual([
            { status: "modified", path: "src/a.ts", previousPath: null },
            { status: "renamed", path: "src/new.ts", previousPath: "src/old.ts" },
            { status: "added", path: "with space.txt", previousPath: null },
        ])
    })

    it("returns nothing for no changes", () => {
        expect(parseNameStatus("")).toEqual([])
    })
})

describe("splitPatchByFile", () => {
    it("cuts at each file's header and nowhere else", () => {
        const first = section(1, "def greet(name):", ['-    return "Hello"', '+    return "Hello!"'])
        // A changed line that itself mentions a diff header must not start a new section.
        const second = section(1, "notes", ["+diff --git a/x b/x is how a section starts"]).replace(
            /greetings\.py/g,
            "notes.txt",
        )

        expect(splitPatchByFile(first + second)).toEqual([first, second])
    })
})

describe("pathOfSection", () => {
    it("reads the path both sides name, with the spaces it may have", () => {
        expect(pathOfSection("diff --git a/src/a.ts b/src/a.ts\nindex 1..2 100644\n")).toBe("src/a.ts")
        expect(pathOfSection("diff --git a/with space.txt b/with space.txt\n")).toBe("with space.txt")
        expect(pathOfSection("diff --git a/a b/a b/a b/a\n")).toBe("a b/a")
    })

    it("is null when the sides differ, and for a path git writes in quotes", () => {
        expect(pathOfSection("diff --git a/src/old.ts b/src/new.ts\n")).toBeNull()
        expect(pathOfSection('diff --git "a/tab\\there.txt" "b/tab\\there.txt"\n')).toBeNull()
    })
})

describe("summarizeSection", () => {
    it("counts added and removed lines", () => {
        const summary = summarizeSection(section(1, "x", ["-a", "-b", "+c"]), MODIFIED)

        expect(summary).toMatchObject({ additions: 1, deletions: 2, isBinary: false })
    })

    it("gives the same key when only the position, the context or the blob ids differ, as after a rebase", () => {
        const changed = ['-    return "Hello"', '+    return "Hello!"']
        const before = summarizeSection(section(1, "def greet(name):", changed), MODIFIED)
        const after = summarizeSection(
            section(40, "def greet(name: str):", changed).replace("1111111..2222222", "3333333..4444444"),
            MODIFIED,
        )

        expect(after.diffKey).toBe(before.diffKey)
    })

    it("gives a different key when the change itself differs", () => {
        const before = summarizeSection(section(1, "x", ['+    return "Hello!"']), MODIFIED)
        const after = summarizeSection(section(1, "x", ['+    return "Hello!!"']), MODIFIED)

        expect(after.diffKey).not.toBe(before.diffKey)
    })

    it("tells an added file from a modified one with the same lines", () => {
        const text = section(1, "x", ["+new"])

        expect(summarizeSection(text, { ...MODIFIED, status: "added" }).diffKey).not.toBe(
            summarizeSection(text, MODIFIED).diffKey,
        )
    })

    it("keys a binary file by its blob ids, since it has no lines", () => {
        const binary = (blobs: string): string =>
            `diff --git a/logo.png b/logo.png\nindex ${blobs}\nBinary files a/logo.png and b/logo.png differ\n`
        const entry: NameStatusEntry = { status: "modified", path: "logo.png", previousPath: null }

        const first = summarizeSection(binary("aaa..bbb"), entry)
        const second = summarizeSection(binary("aaa..ccc"), entry)

        expect(first.isBinary).toBe(true)
        expect(second.diffKey).not.toBe(first.diffKey)
    })
})

describe("describeFileChanges", () => {
    it("pairs each entry with its section, in order", () => {
        const patch =
            section(1, "x", ["+one"]) + section(1, "x", ["+two", "+three"]).replace(/greetings\.py/g, "other.py")
        const entries: NameStatusEntry[] = [MODIFIED, { status: "modified", path: "other.py", previousPath: null }]

        expect(describeFileChanges(entries, patch).map((file) => [file.path, file.additions])).toEqual([
            ["greetings.py", 1],
            ["other.py", 2],
        ])
    })
})
