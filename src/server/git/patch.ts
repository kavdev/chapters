import { createHash } from "node:crypto"

import type { FileChange, FileStatus } from "../../shared/review"

/** One entry of `git diff --name-status -z`. */
export type NameStatusEntry = {
    status: FileStatus
    path: string
    previousPath: string | null
}

const STATUS_BY_LETTER: Record<string, FileStatus> = {
    A: "added",
    M: "modified",
    D: "deleted",
    R: "renamed",
    C: "copied",
    T: "typeChanged",
}

/**
 * Parses `git diff --name-status -z`. Entries are NUL separated: a status, then one path, or two for a rename or
 * copy (old, then new).
 */
export function parseNameStatus(output: string): NameStatusEntry[] {
    const fields = output.split("\0")
    const entries: NameStatusEntry[] = []
    let position = 0

    while (position < fields.length) {
        const statusField = fields[position]
        if (!statusField) {
            break
        }

        const status = STATUS_BY_LETTER[statusField.charAt(0)] ?? "modified"
        if (status === "renamed" || status === "copied") {
            entries.push({ status, previousPath: fields[position + 1] ?? "", path: fields[position + 2] ?? "" })
            position += 3
        } else {
            entries.push({ status, previousPath: null, path: fields[position + 1] ?? "" })
            position += 2
        }
    }

    return entries
}

/**
 * Splits a patch into one section per file. A section starts at its `diff --git` line. Lines inside a hunk always
 * start with `+`, `-`, a space or a backslash, so file content can never be mistaken for a section start.
 */
export function splitPatchByFile(patch: string): string[] {
    const sections: string[] = []
    let sectionStart = -1
    let lineStart = 0

    while (lineStart < patch.length) {
        if (patch.startsWith("diff --git ", lineStart)) {
            if (sectionStart !== -1) {
                sections.push(patch.slice(sectionStart, lineStart))
            }
            sectionStart = lineStart
        }

        const lineEnd = patch.indexOf("\n", lineStart)
        if (lineEnd === -1) {
            break
        }
        lineStart = lineEnd + 1
    }

    if (sectionStart !== -1) {
        sections.push(patch.slice(sectionStart))
    }

    return sections
}

/**
 * The path a section of a patch is about, when both sides name the same one: `diff --git a/<path> b/<path>`.
 * Null for a section whose sides differ, as a rename's do, and for a path git writes in quotes.
 */
export function pathOfSection(section: string): string | null {
    const header = section.slice("diff --git ".length, section.indexOf("\n"))
    // Git writes a path with unusual characters in quotes, with escapes. Such a one is not read here.
    if (!header.startsWith("a/")) {
        return null
    }

    const length = (header.length - "a/".length - " b/".length) / 2
    const path = header.slice("a/".length, "a/".length + length)

    return header === `a/${path} b/${path}` ? path : null
}

type SectionSummary = {
    additions: number
    deletions: number
    isBinary: boolean
    diffKey: string
}

/**
 * Reads one file's section of a patch: its line counts and its diff key.
 *
 * The key hashes only what the diff changes: the added and removed lines, in order. Hunk positions, context lines
 * and blob ids are left out, because a rebase moves all three without changing what the commit does to the file.
 * A binary file or a mode-only change has no such lines, so the key falls back to the header lines that describe
 * it, which include the blob ids.
 */
export function summarizeSection(section: string, entry: NameStatusEntry): SectionSummary {
    const hash = createHash("sha256")
    hash.update(`${entry.status}\0`)

    let additions = 0
    let deletions = 0
    let isBinary = false
    let insideHunk = false
    const headerLines: string[] = []

    for (const line of section.split("\n")) {
        if (line.startsWith("@@")) {
            insideHunk = true
            continue
        }

        if (!insideHunk) {
            if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch")) {
                isBinary = true
            }
            if (!line.startsWith("diff --git ") && !line.startsWith("--- ") && !line.startsWith("+++ ")) {
                headerLines.push(line)
            }
            continue
        }

        if (line.startsWith("+")) {
            additions += 1
            hash.update(`${line}\n`)
        } else if (line.startsWith("-")) {
            deletions += 1
            hash.update(`${line}\n`)
        } else if (line.startsWith("\\")) {
            // "\ No newline at end of file" belongs to the changed line above it.
            hash.update(`${line}\n`)
        }
    }

    if (additions === 0 && deletions === 0) {
        hash.update(headerLines.filter((line) => !line.startsWith("similarity index ")).join("\n"))
    }

    return { additions, deletions, isBinary, diffKey: hash.digest("hex").slice(0, 24) }
}

/**
 * Pairs each `--name-status` entry with its section of the patch. Git writes both in the same order. A file with
 * no section (git prints none for some empty changes) gets a key from its status alone.
 */
export function describeFileChanges(entries: readonly NameStatusEntry[], patch: string): FileChange[] {
    const sections = splitPatchByFile(patch)
    const sectionsAlign = sections.length === entries.length

    return entries.map((entry, position) => {
        const section = sectionsAlign
            ? sections[position]
            : sections.find((candidate) => candidate.includes(` b/${entry.path}\n`))
        const summary = summarizeSection(section ?? "", entry)

        return {
            path: entry.path,
            previousPath: entry.previousPath,
            status: entry.status,
            additions: summary.additions,
            deletions: summary.deletions,
            isBinary: summary.isBinary,
            diffKey: summary.diffKey,
        }
    })
}
