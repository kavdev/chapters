import type { CommitSummary } from "../shared/review"
import {
    commitCommentBody,
    linesOfPatch,
    matchMentionable,
    oldLineOf,
    placeThread,
    takesComment,
    type CommentableLines,
    type FileLines,
    type Mentionable,
    type NewComment,
    type ReviewThread,
    type ThreadPlace,
} from "../shared/reviewThread"

import { CommandError } from "./git/run"
import { readViewerLogin } from "./github/cli"
import {
    createPullRequestComment,
    createReviewComment,
    isPendingReviewRefusal,
    readMentionable,
    readReviewThreads,
    replyToReviewThread,
    setReviewThreadResolved,
    type ThreadReading,
    type ThreadsReading,
} from "./github/threads"
import { keep, type Kept } from "./keep"
import type { ReviewService } from "./reviews"

/** How long the threads read from GitHub are reused. The page asks again every minute. */
const THREADS_FRESH_MILLISECONDS = 20_000

/**
 * How often, and how many times, the threads are read again after a comment was posted, until GitHub's list has
 * it. The list runs a moment behind a comment that was only just made.
 */
const LOOK_AGAIN_AFTER_MILLISECONDS = 700
const LOOKS_FOR_A_NEW_COMMENT = 8

/**
 * How long the people and teams that can be mentioned are reused. Who is in a repository and which teams there
 * are changes rarely, and a restart of the server reads them again.
 */
const MENTIONS_FRESH_MILLISECONDS = 12 * 60 * 60_000

/** What is said when GitHub will not take a comment because a review of the reader's own is under way there. */
const PENDING_REVIEW_REASON =
    "You have a review in progress on GitHub. Submit or discard it there first: until then GitHub keeps a reply hidden inside it, and takes no new comment."

export type ThreadService = ReturnType<typeof createThreadService>

/** What the page gets of a pull request's threads. */
export type ReviewThreads = {
    threads: ReviewThread[]
    /** True while the reader has a review started on GitHub and not submitted. Nothing can be posted then. */
    hasPendingReview: boolean
    /** The pull request's page on GitHub. Null for a review that is not of a pull request. */
    url: string | null
    /**
     * The reader's name on GitHub, which is what a comment posted from here will carry. The page draws a comment
     * under that name while it is on its way. Null when it is not known.
     */
    viewer: string | null
}

/** A run of line numbers as ranges, both ends included. */
function rangesOf(lines: readonly number[]): [number, number][] {
    const ranges: [number, number][] = []
    for (const line of [...lines].sort((left, right) => left - right)) {
        const last = ranges.at(-1)
        if (last && line <= last[1] + 1) {
            last[1] = line
        } else {
            ranges.push([line, line])
        }
    }

    return ranges
}

/**
 * The review threads of a review's pull request on GitHub, each placed in the chapter it belongs to, and what
 * can be done on GitHub from here: reply to a thread, resolve or reopen one, and start a new one on lines, on a
 * file or on a commit. All of it acts on GitHub as the signed-in user.
 */
export function createThreadService(reviews: ReviewService) {
    const readings = new Map<string, Kept<ThreadsReading>>()
    const mentions = new Map<string, Kept<{ everyone: Mentionable[]; isComplete: boolean }>>()
    /** A file's lines in a commit's diff. A commit never changes, so they are read once. */
    const fileLines = new Map<string, Promise<FileLines>>()
    /** Where GitHub takes a comment in each file of a commit, which does not change either. */
    const commentables = new Map<string, Promise<Record<string, CommentableLines>>>()

    function linesIn(reviewId: string, commit: CommitSummary, path: string): Promise<FileLines> {
        const key = `${commit.sha}:${path}`
        let lines = fileLines.get(key)
        if (!lines) {
            lines = reviews.filePatch(reviewId, { kind: "commit", sha: commit.sha }, [path]).then(linesOfPatch)
            fileLines.set(key, lines)
            lines.catch(() => fileLines.delete(key))
        }

        return lines
    }

    /**
     * Where a thread is drawn: under its lines in the chapter that changes them, found by the code the thread was
     * written on. One with no lines to find, a thread on a whole file or one whose lines are in no chapter any
     * more, is drawn above its file's diff: in the chapter of the commit it was started on, when that commit is
     * still one, and else in the last chapter that has the file. One whose file is in no chapter has no place.
     */
    async function placeOf(
        reviewId: string,
        thread: ThreadReading,
        commits: readonly CommitSummary[],
    ): Promise<ThreadPlace | null> {
        const withFile = commits.filter((commit) => commit.files.some((file) => file.path === thread.path))
        const last = withFile.at(-1)
        if (!last) {
            return null
        }

        const chapters = await Promise.all(
            withFile.map(async (commit) => ({
                changeKey: commit.changeKey,
                lines: await linesIn(reviewId, commit, thread.path).catch((): FileLines => ({
                    additions: new Map(),
                    deletions: new Map(),
                })),
            })),
        )
        const found = placeThread(thread, chapters)
        if (!found) {
            const startedOn = withFile.find((commit) => commit.sha === thread.commitSha)

            return { changeKey: (startedOn ?? last).changeKey, lines: null }
        }

        return {
            changeKey: found.changeKey,
            lines: { side: thread.side, start: Math.max(1, found.line - thread.size + 1), end: found.line },
        }
    }

    async function read(reviewId: string): Promise<{ key: string; repository: string; number: number } | null> {
        const place = await reviews.pullRequestPlace(reviewId)

        return place && { key: `${place.repository}/${place.number}`, ...place }
    }

    function readingOf(pullRequest: { key: string; repository: string; number: number }): Promise<ThreadsReading> {
        return keep(readings, pullRequest.key, THREADS_FRESH_MILLISECONDS, () =>
            readReviewThreads(pullRequest.repository, pullRequest.number),
        )
    }

    async function requirePullRequest(reviewId: string) {
        const pullRequest = await read(reviewId)
        if (!pullRequest) {
            throw new Error("This review is not of a pull request.")
        }

        return pullRequest
    }

    /** Refuses a thread that is not one of the review's pull request, so a page can only act on its own. */
    async function requireThread(reviewId: string, threadId: string) {
        const pullRequest = await requirePullRequest(reviewId)
        const reading = await readingOf(pullRequest)
        if (!reading.threads.some((thread) => thread.id === threadId)) {
            throw new Error("That thread is not part of this review's pull request.")
        }

        return { pullRequest, reading }
    }

    /**
     * Posts something. A refusal is passed on in GitHub's own words, without the command that was run, since the
     * page shows it to the reader. When GitHub refuses because a review of the reader's is under way, that is
     * said plainly.
     */
    async function post(key: string, send: () => Promise<void>): Promise<void> {
        try {
            await send()
        } catch (error) {
            if (error instanceof CommandError && isPendingReviewRefusal(`${error.stderr} ${error.stdout}`)) {
                throw new Error(PENDING_REVIEW_REASON)
            }
            if (error instanceof CommandError) {
                throw new Error(error.stderr.trim().replace(/^gh: /, "") || "GitHub's command line failed.")
            }

            throw error
        } finally {
            readings.delete(key)
        }
    }

    /**
     * Reads the threads until one holds a comment that was just posted, and keeps that reading, so the page that
     * asks next is shown the comment. Gives up quietly after a few seconds: the comment is on GitHub either way,
     * and the next reading brings it.
     */
    async function waitFor(
        pullRequest: { key: string; repository: string; number: number },
        commentId: string,
    ): Promise<void> {
        for (let look = 0; look < LOOKS_FOR_A_NEW_COMMENT; look += 1) {
            const reading = await readReviewThreads(pullRequest.repository, pullRequest.number).catch(() => null)
            const hasIt = reading?.threads.some((thread) => thread.comments.some((each) => each.id === commentId))
            if (reading && hasIt) {
                readings.set(pullRequest.key, { readAt: Date.now(), value: Promise.resolve(reading) })

                return
            }

            await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_AFTER_MILLISECONDS))
        }
    }

    async function requireCommit(reviewId: string, sha: string) {
        const snapshot = await reviews.snapshot(reviewId)
        const commit = snapshot.status === "ready" ? snapshot.commits.find((each) => each.sha === sha) : undefined
        if (snapshot.status !== "ready" || !commit) {
            throw new Error("That commit is no longer part of the review. Reload the page.")
        }

        return { snapshot, commit }
    }

    /**
     * Where GitHub takes a comment in each file of a chapter. GitHub goes by the pull request's diff up to the
     * commit the comment is made on, and only has a place for a line that diff shows:
     *
     * - A line of the new side counts when that diff shows it, changed or among the few unchanged lines around
     *   a change.
     * - A line the chapter removes counts when it was there before the pull request, since GitHub numbers the
     *   old side as the file was then. One the pull request itself added earlier has no number there.
     */
    function commentable(reviewId: string, sha: string): Promise<Record<string, CommentableLines>> {
        const known = commentables.get(sha)
        if (known) {
            return known
        }

        const found = (async () => {
            const { snapshot, commit } = await requireCommit(reviewId, sha)
            const nothing = new Map<string, string>()
            // Read for all of the commit's files at once. One git process for each file, as it was, started
            // hundreds at the same moment for a commit of many files.
            const upTo = (toSha: string, paths: readonly string[]): Promise<Map<string, string>> =>
                toSha === snapshot.mergeBaseSha
                    ? Promise.resolve(nothing)
                    : reviews.filePatches(reviewId, { kind: "range", fromSha: snapshot.mergeBaseSha, toSha }, paths)
            const parentSha = commit.parentRevision
            const paths = commit.files.map((file) => file.path)
            const [wholes, befores, owns] = await Promise.all([
                upTo(commit.sha, paths),
                upTo(
                    parentSha,
                    commit.files.map((file) => file.previousPath ?? file.path),
                ),
                reviews.filePatches(reviewId, { kind: "commit", sha: commit.sha }, paths),
            ])
            // What was read of the commit's own diff serves the threads of these files too.
            for (const path of paths) {
                const key = `${commit.sha}:${path}`
                if (!fileLines.has(key)) {
                    fileLines.set(key, Promise.resolve(linesOfPatch(owns.get(path) ?? "")))
                }
            }

            const entries = await Promise.all(
                commit.files.map(async (file): Promise<[string, CommentableLines]> => {
                    const whole = linesOfPatch(wholes.get(file.path) ?? "")
                    const before = befores.get(file.previousPath ?? file.path) ?? ""
                    const own = await linesIn(reviewId, commit, file.path)

                    const deletions: Record<string, number> = {}
                    for (const [line, removed] of own.deletions) {
                        const lineBefore = removed.isChanged ? oldLineOf(before, line) : null
                        if (lineBefore !== null && whole.deletions.get(lineBefore)?.isChanged) {
                            deletions[String(line)] = lineBefore
                        }
                    }

                    return [file.path, { additions: rangesOf([...whole.additions.keys()]), deletions }]
                }),
            )

            return Object.fromEntries(entries)
        })()
        commentables.set(sha, found)
        found.catch(() => commentables.delete(sha))

        return found
    }

    return {
        /** No threads for a review that is not of a pull request. */
        async forReview(reviewId: string): Promise<ReviewThreads> {
            const pullRequest = await read(reviewId)
            if (!pullRequest) {
                return { threads: [], hasPendingReview: false, url: null, viewer: null }
            }

            const [reading, viewer] = await Promise.all([readingOf(pullRequest), readViewerLogin().catch(() => null)])
            const snapshot = reading.threads.length > 0 ? await reviews.snapshot(reviewId) : null
            const commits = snapshot?.status === "ready" ? snapshot.commits : []
            const threads = await Promise.all(
                reading.threads.map(async (source) => {
                    const { line: _line, size: _size, lead: _lead, commitSha: _commitSha, ...thread } = source

                    return { ...thread, place: await placeOf(reviewId, source, commits) }
                }),
            )

            return { threads, hasPendingReview: reading.hasPendingReview, url: reading.url, viewer }
        },

        commentable,

        async reply(reviewId: string, threadId: string, body: string): Promise<void> {
            const { pullRequest, reading } = await requireThread(reviewId, threadId)
            if (reading.hasPendingReview) {
                throw new Error(PENDING_REVIEW_REASON)
            }

            await post(pullRequest.key, () => replyToReviewThread(threadId, body))
        },

        async setResolved(reviewId: string, threadId: string, isResolved: boolean): Promise<void> {
            const { pullRequest } = await requireThread(reviewId, threadId)
            await post(pullRequest.key, () => setReviewThreadResolved(threadId, isResolved))
        },

        /**
         * Starts a thread on GitHub from a chapter: on lines of a file's diff there, or on the whole file. The
         * lines come as the chapter's diff numbers them, and are turned into GitHub's numbering here. Returns the
         * id the new comment has in the list of threads, so the page can tell when that list has it.
         */
        async comment(reviewId: string, comment: NewComment): Promise<{ posted: string }> {
            const pullRequest = await requirePullRequest(reviewId)
            const { commit } = await requireCommit(reviewId, comment.sha)
            if (!commit.files.some((file) => file.path === comment.path)) {
                throw new Error("That file is not part of this chapter.")
            }

            let lines: { side: "LEFT" | "RIGHT"; start: number; end: number } | null = null
            if (comment.lines) {
                const places = (await commentable(reviewId, comment.sha))[comment.path]
                if (!takesComment(places, comment.lines)) {
                    throw new Error("GitHub has no place for a comment on those lines.")
                }

                const numbered = (line: number): number =>
                    comment.lines?.side === "deletions" ? (places?.deletions[String(line)] ?? line) : line
                lines = {
                    side: comment.lines.side === "deletions" ? "LEFT" : "RIGHT",
                    start: numbered(comment.lines.start),
                    end: numbered(comment.lines.end),
                }
            }

            let commentId = ""
            await post(pullRequest.key, async () => {
                commentId = await createReviewComment(pullRequest.repository, pullRequest.number, {
                    commitId: commit.sha,
                    path: comment.path,
                    lines,
                    body: comment.body,
                })
            })
            await waitFor(pullRequest, commentId)

            return { posted: commentId }
        },

        /**
         * Comments on a commit as a whole. GitHub has no thread for that, so it goes under the pull request with
         * a first line that names the commit, which is how it is found again for its chapter. Returns the new
         * comment's page on GitHub, which is what the pull request's conversation names it by.
         */
        async commentOnCommit(reviewId: string, sha: string, body: string): Promise<{ posted: string }> {
            const pullRequest = await requirePullRequest(reviewId)
            const { commit } = await requireCommit(reviewId, sha)

            let url = ""
            await post(pullRequest.key, async () => {
                const words = commitCommentBody(commit, body)
                url = await createPullRequestComment(pullRequest.repository, pullRequest.number, words)
            })
            reviews.forgetPullRequest(reviewId)

            return { posted: url }
        },

        /**
         * The people and teams that can be mentioned whose name matches what was typed after an @. Everyone is
         * read from GitHub once and kept, and what is typed is matched here, so the list keeps up with the keys.
         * Only a repository with more people or teams than one reading holds asks GitHub for each thing typed.
         */
        async mentionable(reviewId: string, typed: string): Promise<Mentionable[]> {
            const { repository } = await requirePullRequest(reviewId)
            const all = await keep(mentions, repository, MENTIONS_FRESH_MILLISECONDS, () =>
                readMentionable(repository, null),
            )
            if (all.isComplete || typed === "") {
                return matchMentionable(all.everyone, typed)
            }

            const found = await keep(
                mentions,
                `${repository} ${typed.toLowerCase()}`,
                MENTIONS_FRESH_MILLISECONDS,
                () => readMentionable(repository, typed),
            )

            return found.everyone
        },
    }
}
