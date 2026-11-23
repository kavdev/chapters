import { CommandError, runGit } from "./run"

/** One line of a file that contains the search text. */
type CodeMatch = { path: string; line: number; text: string }

export type SearchResult = {
    /** Files whose path contains the search text, best matches first. */
    files: string[]
    /** Lines that contain the search text. */
    matches: CodeMatch[]
    /** True when there were more results than are returned. */
    isTruncated: boolean
}

const MAX_FILES = 40
const MAX_MATCHES = 300
/** One file full of matches should not crowd out every other file. */
const MAX_MATCHES_PER_FILE = 30
const MAX_LINE_CHARACTERS = 300

/** A commit's file list never changes, so it is read once per commit and kept for the few most recent. */
const MAX_CACHED_FILE_LISTS = 12
const fileListCache = new Map<string, Promise<string[]>>()

function listFiles(gitDirectory: string, sha: string): Promise<string[]> {
    const cacheKey = `${gitDirectory}\0${sha}`
    let pending = fileListCache.get(cacheKey)
    if (!pending) {
        pending = runGit(gitDirectory, ["ls-tree", "-r", "--name-only", "-z", sha]).then((output) =>
            output.split("\0").filter((path) => path.length > 0),
        )
        fileListCache.set(cacheKey, pending)
        pending.catch(() => fileListCache.delete(cacheKey))

        if (fileListCache.size > MAX_CACHED_FILE_LISTS) {
            const oldestKey = fileListCache.keys().next().value
            if (oldestKey !== undefined) {
                fileListCache.delete(oldestKey)
            }
        }
    }

    return pending
}

/**
 * The files at a commit whose path contains every word of the query, ignoring case. Files whose name contains
 * the query come before files that only have it in a folder name, and shorter paths come first within each.
 */
async function searchFileNames(gitDirectory: string, sha: string, query: string): Promise<string[]> {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const wholeQuery = query.toLowerCase().trim()
    const paths = await listFiles(gitDirectory, sha)

    const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1).toLowerCase()
    const rank = (path: string): number => (nameOf(path).includes(wholeQuery) ? 0 : 1)

    return paths
        .filter((path) => {
            const lowerPath = path.toLowerCase()

            return words.every((word) => lowerPath.includes(word))
        })
        .sort((left, right) => rank(left) - rank(right) || left.length - right.length)
}

/**
 * The lines at a commit that contain the query as plain text, found with `git grep` on the commit's tree, so no
 * checkout is needed. Case is ignored unless the query has a capital letter in it.
 */
async function searchContents(gitDirectory: string, sha: string, query: string): Promise<CodeMatch[]> {
    const caseOption = /[A-Z]/.test(query) ? [] : ["--ignore-case"]

    let output: string
    try {
        output = await runGit(gitDirectory, [
            "grep",
            "--line-number",
            "-I",
            "--null",
            "--fixed-strings",
            "--max-count",
            String(MAX_MATCHES_PER_FILE),
            ...caseOption,
            "-e",
            query,
            sha,
        ])
    } catch (error) {
        // git grep exits with 1 when nothing matches.
        if (error instanceof CommandError && error.exitCode === 1) {
            return []
        }
        throw error
    }

    // With --null each line reads `<sha>:<path> NUL <line number> NUL <text>`.
    return output
        .split("\n")
        .filter((line) => line.length > 0)
        .map((line) => {
            const [location = "", lineNumber = "", ...text] = line.split("\0")

            return {
                path: location.slice(location.indexOf(":") + 1),
                line: Number(lineNumber),
                text: text.join("").slice(0, MAX_LINE_CHARACTERS),
            }
        })
}

/** Searches a commit's files by name and by content. A query of one character searches names only. */
export async function searchCommit(gitDirectory: string, sha: string, query: string): Promise<SearchResult> {
    const trimmed = query.trim()
    if (!trimmed) {
        return { files: [], matches: [], isTruncated: false }
    }

    const [files, matches] = await Promise.all([
        searchFileNames(gitDirectory, sha, trimmed),
        trimmed.length < 2 ? [] : searchContents(gitDirectory, sha, trimmed),
    ])

    return {
        files: files.slice(0, MAX_FILES),
        matches: matches.slice(0, MAX_MATCHES),
        isTruncated: files.length > MAX_FILES || matches.length > MAX_MATCHES,
    }
}
