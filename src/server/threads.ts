import type { CommitSummary } from "../shared/review"
import {
    linesOfPatch,
    matchMentionable,
    placeThread,
    type FileLines,
    type Mentionable,
    type ReviewThread,
    type ThreadPlace,
} from "../shared/reviewThread"

import { CommandError } from "./git/run"
import { readViewerLogin } from "./github/cli"
import {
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
 * How long the people and teams that can be mentioned are reused. Who is in a repository and which teams there
 * are changes rarely, and a restart of the server reads them again.
 */
const MENTIONS_FRESH_MILLISECONDS = 12 * 60 * 60_000

/** What is said when a reply is not posted because a review of the reader's own is under way on GitHub. */
const PENDING_REVIEW_REASON =
    "You have a review in progress on GitHub. Submit or discard it there first: until then GitHub keeps a reply hidden inside it."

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

/**
 * The review threads of a review's pull request on GitHub, each placed in the chapter it belongs to, and what
 * can be done on GitHub from here: reply to a thread, and resolve or reopen one. All of it acts on GitHub as the
 * signed-in user.
 */
export function createThreadService(reviews: ReviewService) {
    const readings = new Map<string, Kept<ThreadsReading>>()
    const mentions = new Map<string, Kept<{ everyone: Mentionable[]; isComplete: boolean }>>()
    /** A file's lines in a commit's diff. A commit never changes, so they are read once. */
    const fileLines = new Map<string, Promise<FileLines>>()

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
     * page shows it to the reader.
     */
    async function post(key: string, send: () => Promise<void>): Promise<void> {
        try {
            await send()
        } catch (error) {
            if (error instanceof CommandError) {
                throw new Error(error.stderr.trim().replace(/^gh: /, "") || "GitHub's command line failed.")
            }

            throw error
        } finally {
            readings.delete(key)
        }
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
