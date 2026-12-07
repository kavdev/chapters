import { createHash, randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import { dirname } from "node:path"

import { TRPCError } from "@trpc/server"

import { changedChapters } from "../shared/change"
import type { PullRequestOverview } from "../shared/pullRequest"
import { pullRequestOverviewSchema } from "../shared/pullRequest.schema"
import {
    ROOT_BASE,
    type ChangeSelection,
    type CommitSummary,
    type ReviewInfo,
    type ReviewSnapshot,
    type ViewState,
} from "../shared/review"
import { DEFAULT_VIEW_STATE, viewStateSchema } from "../shared/review.schema"

import type { Database } from "./database"
import { openCommitInEditor } from "./editor"
import { approvePullRequest, readPullRequest, type PullRequestReading } from "./github/pullRequest"
import type { EventBus } from "./events"
import type { Review } from "./generated/prisma/client"
import { readChangeSet, readCommits, readFileAtRevision, readFilePatch, readFilePatches } from "./git/changes"
import {
    currentBranchRef,
    defaultBaseRef,
    emptyTree,
    resolveRepository,
    resolveRevision,
    resolveRevisions,
    type Repository,
} from "./git/repository"
import { CommandError, runGit, runGitHubCli } from "./git/run"
import { searchCommit, type SearchResult } from "./git/search"
import { watchRepository } from "./git/watch"

export type OpenReviewInput = {
    /** A directory inside the repository's checkout, usually where the command was run. */
    directory: string
    /** A pull request number (`6970`, `#6970`), a branch, or `BASE..HEAD`. Empty means the current branch. */
    target?: string
    /** What the head is compared with. Defaults to the remote's default branch. */
    base?: string
    title?: string
}

type ResolvedTarget = {
    kind: "range" | "pullRequest"
    baseRef: string
    headRef: string
    title: string
    pullRequestNumber: number | null
    pullRequestUrl: string | null
}

/**
 * The head and base a review's snapshot was last read at. `ownHeadSha` is where the review's own ref is, and
 * `headSha` the head the review shows: the same, or Claude's changes while they are not pushed.
 */
type RefState = { headSha: string | null; baseSha: string | null; ownHeadSha: string | null }

export type ReviewService = ReturnType<typeof createReviewService>

export function createReviewService(database: Database, events: EventBus) {
    /** The latest snapshot of each review, kept until its head or base moves. */
    const snapshots = new Map<string, { refs: RefState; snapshot: ReviewSnapshot }>()
    /** The ref state pages were last told about, so one move is announced once. */
    const announced = new Map<string, RefState>()
    const watchedRepositories = new Set<string>()
    /** The last reading of each pull request, kept briefly so several tabs don't each ask GitHub. */
    const pullRequestReadings = new Map<string, { readAt: number; overview: Promise<PullRequestOverview> }>()

    /**
     * Reads a review's pull request from GitHub and brings the local copy in step with it: when the pull request
     * has new commits, or its base branch has moved, they are fetched and the pages told.
     */
    async function readAndSyncPullRequest(review: Review, url: string): Promise<PullRequestOverview> {
        const reading = await readPullRequest(url)
        const hasMoved = await syncWithGitHub(database, review, reading)

        let { overview } = reading
        // The review is named after the pull request as it was titled when the review was opened. GitHub is the
        // source of the title, so a pull request renamed since gives the review its new name. A title the reader
        // chose with `--title` does not start with the number, and is left alone.
        const title = `#${overview.number} ${overview.title}`
        const isRenamed = review.title !== title && review.title.startsWith(`#${overview.number} `)
        if (isRenamed) {
            await database.review.update({ where: { id: review.id }, data: { title } }).catch(() => undefined)
        }
        if (hasMoved || isRenamed) {
            events.publish({ type: "reviewChanged", reviewId: review.id })
        }

        if (overview.state === "open") {
            // GitHub only says a pull request is behind when the repository requires it to be up to date. Git
            // knows either way: it is behind when the base branch's commit is not part of its history.
            const baseTipSha = reading.baseTipSha ?? reading.baseSha
            const isBaseInHead = await isAncestor(review.repositoryKey, baseTipSha, reading.headSha)
            overview = { ...overview, isBehindBase: isBaseInHead === null ? overview.isBehindBase : !isBaseInHead }
        }

        // Kept for the next time the review is opened, to be shown while GitHub is asked again.
        await database.review
            .update({ where: { id: review.id }, data: { lastOverview: JSON.stringify(overview) } })
            .catch(() => undefined)

        return overview
    }

    async function requireReview(reviewId: string): Promise<Review> {
        const review = await database.review.findUnique({ where: { id: reviewId } })
        if (!review) {
            // A wrong address and not a fault of the server: answered as not found, and not logged as an error.
            throw new TRPCError({ code: "NOT_FOUND", message: `There is no review ${reviewId}.` })
        }

        return review
    }

    /** Readings of a review's refs that are under way, shared by the requests that ask at the same moment. */
    const refReadings = new Map<string, Promise<RefState>>()

    /**
     * A review's head and base as they are now. A page asks for a review's commits, marks, guides, notes and
     * tickets at once, and each of those needs this: they share one reading instead of each starting its own.
     */
    function readRefStateShared(review: Review): Promise<RefState> {
        const key = `${review.id}\0${review.baseRef}\0${review.headRef}`
        let reading = refReadings.get(key)
        if (!reading) {
            reading = readRefState(review).finally(() => refReadings.delete(key))
            refReadings.set(key, reading)
        }

        return reading
    }

    async function readRefState(review: Review): Promise<RefState> {
        const [ownHeadSha, baseSha, changes] = await Promise.all([
            resolveRevision(review.repositoryKey, review.headRef),
            review.baseRef === ROOT_BASE
                ? emptyTree(review.repositoryKey)
                : resolveRevision(review.repositoryKey, review.baseRef),
            database.changeRun.findUnique({ where: { reviewId: review.id }, select: { resultSha: true } }),
        ])
        const resultSha =
            changes?.resultSha && changes.resultSha !== ownHeadSha
                ? await resolveRevision(review.repositoryKey, changes.resultSha)
                : null

        return { headSha: shownHead(ownHeadSha, resultSha), baseSha, ownHeadSha }
    }

    /** Starts watching a repository's refs, once, and announces every review in it whose head or base moves. */
    function ensureWatching(gitDirectory: string): void {
        if (watchedRepositories.has(gitDirectory)) {
            return
        }
        watchedRepositories.add(gitDirectory)

        watchRepository(gitDirectory, () => {
            void announceMovedReviews(gitDirectory).catch((error) => {
                console.warn(`Could not check ${gitDirectory} for changes. ${String(error)}`)
            })
        })
    }

    async function announceMovedReviews(gitDirectory: string): Promise<void> {
        // A review no page has asked for since the server started has nobody waiting on it.
        const reviews = (await database.review.findMany({ where: { repositoryKey: gitDirectory } })).filter((review) =>
            announced.has(review.id),
        )
        if (reviews.length === 0) {
            return
        }

        // Every review's head and base are read with one git process. This runs once a minute for as long as
        // the server does, and one process for each ref of each review added up to hundreds each time. Claude's
        // changes, where a review has them, are read along, so the head is the one the review shows.
        const rootRevision = await emptyTree(gitDirectory)
        const changes = await database.changeRun.findMany({
            where: { repositoryKey: gitDirectory },
            select: { reviewId: true, resultSha: true },
        })
        const resultShas = new Map(changes.map((change) => [change.reviewId, change.resultSha]))
        const refs = reviews.flatMap((review) => [
            review.headRef,
            review.baseRef === ROOT_BASE ? "HEAD" : review.baseRef,
            // A review without changes asks for its head twice, which keeps every review at three places.
            resultShas.get(review.id) ?? review.headRef,
        ])
        const shas = await resolveRevisions(gitDirectory, refs)

        for (const [position, review] of reviews.entries()) {
            const known = announced.get(review.id)
            if (!known) {
                continue
            }

            const ownHeadSha = shas[position * 3] ?? null
            const current: RefState = {
                headSha: shownHead(ownHeadSha, shas[position * 3 + 2] ?? null),
                baseSha: review.baseRef === ROOT_BASE ? rootRevision : (shas[position * 3 + 1] ?? null),
                ownHeadSha,
            }
            if (!sameRefs(current, known)) {
                announced.set(review.id, current)
                events.publish({ type: "reviewChanged", reviewId: review.id })
            }
        }
    }

    return {
        /** Creates the review for a target, or reopens the one that already covers the same base and head. */
        async open(input: OpenReviewInput): Promise<ReviewInfo> {
            const repository = await resolveRepository(input.directory)
            const target = await resolveTarget(repository, input)

            const existing = await database.review.findUnique({
                where: {
                    repositoryKey_baseRef_headRef: {
                        repositoryKey: repository.gitDirectory,
                        baseRef: target.baseRef,
                        headRef: target.headRef,
                    },
                },
            })
            const details = {
                repositoryPath: repository.checkoutPath,
                title: input.title ?? target.title,
                kind: target.kind,
                pullRequestNumber: target.pullRequestNumber,
                pullRequestUrl: target.pullRequestUrl,
                openedAt: new Date(),
            }

            const review = existing
                ? await database.review.update({ where: { id: existing.id }, data: details })
                : await database.review.create({
                      data: {
                          id: randomBytes(6).toString("hex"),
                          repositoryKey: repository.gitDirectory,
                          baseRef: target.baseRef,
                          headRef: target.headRef,
                          ...details,
                      },
                  })

            events.publish({ type: "reviewsChanged" })
            if (existing) {
                // A pull request's head may just have been fetched.
                events.publish({ type: "reviewChanged", reviewId: review.id })
            }

            return toReviewInfo(review)
        },

        async list(): Promise<ReviewInfo[]> {
            const reviews = await database.review.findMany({ orderBy: { openedAt: "desc" } })

            return reviews.map(toReviewInfo)
        },

        async remove(reviewId: string): Promise<void> {
            await database.review.delete({ where: { id: reviewId } })
            snapshots.delete(reviewId)
            announced.delete(reviewId)
            events.publish({ type: "reviewsChanged" })
        },

        /** The review as git has it right now. Rebuilt only when its head or base has moved. */
        async snapshot(reviewId: string): Promise<ReviewSnapshot> {
            let review = await requireReview(reviewId)
            ensureWatching(review.repositoryKey)

            let refs = await readRefStateShared(review)
            if (!refs.baseSha && review.pullRequestUrl) {
                // The base branch is gone. For a pull request that usually means it was pointed at another one,
                // which GitHub knows. Without this the review could not be shown, and so would never ask.
                const reading = await readPullRequest(review.pullRequestUrl).catch(() => null)
                if (reading && (await syncWithGitHub(database, review, reading).catch(() => false))) {
                    review = await requireReview(reviewId)
                    refs = await readRefState(review)
                }
            }
            announced.set(reviewId, refs)

            const cached = snapshots.get(reviewId)
            if (cached && sameRefs(cached.refs, refs) && cached.snapshot.review.title === review.title) {
                return cached.snapshot
            }

            const snapshot = await buildSnapshot(review, refs)
            snapshots.set(reviewId, { refs, snapshot })

            return snapshot
        },

        /**
         * A review's pull request as GitHub has it now, or null for a review of local refs. The page asks again
         * every minute while it is on screen, which is what keeps the review in step with GitHub.
         */
        async pullRequest(reviewId: string): Promise<PullRequestOverview | null> {
            const review = await requireReview(reviewId)
            if (!review.pullRequestUrl || review.pullRequestNumber === null) {
                return null
            }

            const cached = pullRequestReadings.get(reviewId)
            if (cached && Date.now() - cached.readAt < PULL_REQUEST_FRESH_MILLISECONDS) {
                return cached.overview
            }

            const overview = readAndSyncPullRequest(review, review.pullRequestUrl)
            pullRequestReadings.set(reviewId, { readAt: Date.now(), overview })
            overview.catch(() => pullRequestReadings.delete(reviewId))

            return overview
        },

        /** Has the pull request read from GitHub anew the next time it is asked for, after something was posted. */
        forgetPullRequest(reviewId: string): void {
            pullRequestReadings.delete(reviewId)
        },

        /**
         * Puts the labels GitHub answered a change of them with into the reading kept of the pull request, so a
         * tab that asks while the reading is fresh gets them. A change of labels is all that changed, and reading
         * the whole pull request again for it would cost GitHub two large queries.
         */
        keepPullRequestLabels(reviewId: string, labels: PullRequestOverview["labels"]): void {
            const cached = pullRequestReadings.get(reviewId)
            if (cached) {
                const overview = cached.overview.then((kept) => ({ ...kept, labels }))
                overview.catch(() => undefined)
                pullRequestReadings.set(reviewId, { readAt: cached.readAt, overview })
            }
        },

        /**
         * The review's pull request as GitHub had it the last time it was read, or null when it never was. It is
         * what the page shows in the seconds a fresh reading takes.
         */
        async lastPullRequest(reviewId: string): Promise<PullRequestOverview | null> {
            const review = await requireReview(reviewId)
            const parsed = pullRequestOverviewSchema.safeParse(parseJson(review.lastOverview ?? "null"))

            // A reading stored by an older version, in a shape this one doesn't know, counts as none.
            return parsed.success ? parsed.data : null
        },

        /** Approves the review's pull request as the signed-in GitHub user. */
        async approvePullRequest(reviewId: string): Promise<void> {
            const review = await requireReview(reviewId)
            if (!review.pullRequestUrl) {
                throw new Error("This review is not of a pull request.")
            }

            const { overview } = await readPullRequest(review.pullRequestUrl)
            await approvePullRequest(overview)
            pullRequestReadings.delete(reviewId)
        },

        /**
         * Points a ref of the tool's own at each commit, so git keeps it. A commit a file was reviewed in stops
         * being part of any branch once it is rebased or amended, and git would in time delete it. Keeping it
         * is what lets the page show what changed in a file since it was reviewed.
         */
        async keepCommits(reviewId: string, shas: readonly string[]): Promise<void> {
            const review = await requireReview(reviewId)

            for (const sha of new Set(shas)) {
                await runGit(review.repositoryKey, ["update-ref", `refs/chapters/reviewed/${sha}`, sha]).catch(
                    () => undefined,
                )
            }
        },

        /** Searches the repository as it was at a commit, by file name and by content. */
        async search(reviewId: string, sha: string, query: string): Promise<SearchResult> {
            return searchCommit((await requireReview(reviewId)).repositoryKey, sha, query)
        },

        /** A file's text at a commit, or null when the commit has no such file. */
        async fileAt(reviewId: string, sha: string, path: string): Promise<string | null> {
            return readFileAtRevision((await requireReview(reviewId)).repositoryKey, sha, path)
        },

        /** Opens the repository at a commit in the user's editor and returns the folder it opened. */
        async openInEditor(reviewId: string, sha: string): Promise<string> {
            const review = await requireReview(reviewId)

            return openCommitInEditor(review.repositoryKey, review.repositoryPath, sha)
        },

        /** The patch of one file for a selection, without reading the rest of the change. */
        async filePatch(reviewId: string, selection: ChangeSelection, paths: readonly string[]): Promise<string> {
            const review = await requireReview(reviewId)
            const [fromRevision, toRevision] = await selectionRevisions(review, selection)

            return readFilePatch(review.repositoryKey, fromRevision, toRevision, paths)
        },

        /**
         * The patch of each of some files for a selection, by path, read together. A file the selection leaves
         * alone has no entry. Each is what `filePatch` gives for that path alone.
         */
        async filePatches(
            reviewId: string,
            selection: ChangeSelection,
            paths: readonly string[],
        ): Promise<Map<string, string>> {
            const review = await requireReview(reviewId)
            const [fromRevision, toRevision] = await selectionRevisions(review, selection)
            const read = await readFilePatches(review.repositoryKey, fromRevision, toRevision, paths)
            if (!read.isComplete) {
                // A path git writes in quotes is read by itself, as before.
                for (const path of paths.filter((each) => !read.byPath.has(each))) {
                    read.byPath.set(path, await readFilePatch(review.repositoryKey, fromRevision, toRevision, [path]))
                }
            }

            return read.byPath
        },

        /** The patch text of a selection. */
        async patch(reviewId: string, selection: ChangeSelection): Promise<string> {
            const review = await requireReview(reviewId)
            const [fromRevision, toRevision] = await selectionRevisions(review, selection)
            const changeSet = await readChangeSet(review.repositoryKey, fromRevision, toRevision)

            return changeSet.patch
        },

        /** Both sides of one file, so the page can show lines the patch leaves out. */
        async fileContents(
            reviewId: string,
            selection: ChangeSelection,
            path: string,
            previousPath: string | null,
        ): Promise<{ before: string | null; after: string | null }> {
            const review = await requireReview(reviewId)
            const [fromRevision, toRevision] = await selectionRevisions(review, selection)
            const [before, after] = await Promise.all([
                readFileAtRevision(review.repositoryKey, fromRevision, previousPath ?? path),
                readFileAtRevision(review.repositoryKey, toRevision, path),
            ])

            return { before, after }
        },

        async viewState(reviewId: string): Promise<ViewState> {
            const review = await requireReview(reviewId)
            const parsed = viewStateSchema.safeParse(parseJson(review.viewState))

            return parsed.success ? parsed.data : DEFAULT_VIEW_STATE
        },

        async setViewState(reviewId: string, viewState: ViewState): Promise<void> {
            await database.review.update({ where: { id: reviewId }, data: { viewState: JSON.stringify(viewState) } })
        },

        /**
         * A directory inside the review's repository to run commands in: the checkout it was opened from, or the
         * repository's main checkout when that one is gone, as a worktree is once its branch has landed.
         */
        async directoryOf(reviewId: string): Promise<string> {
            const review = await requireReview(reviewId)

            return existsSync(review.repositoryPath) ? review.repositoryPath : dirname(review.repositoryKey)
        },

        /** The review's pull request as its repository on GitHub (`owner/name`) and its number. Null without one. */
        async pullRequestPlace(reviewId: string): Promise<{ repository: string; number: number } | null> {
            const review = await requireReview(reviewId)
            const match = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/\d+/.exec(review.pullRequestUrl ?? "")

            return match?.[1] && review.pullRequestNumber !== null
                ? { repository: match[1], number: review.pullRequestNumber }
                : null
        },

        async repositoryKey(reviewId: string): Promise<string> {
            return (await requireReview(reviewId)).repositoryKey
        },

        /** The commit the review's base is at now: for an open pull request, its base branch as last fetched. */
        async baseSha(reviewId: string): Promise<string | null> {
            return (await readRefStateShared(await requireReview(reviewId))).baseSha
        },

        /**
         * The commit the review's own ref is at now: the branch as it is, whatever the review shows while Claude's
         * changes are not pushed. Null when the ref is gone.
         */
        async ownHeadSha(reviewId: string): Promise<string | null> {
            return (await readRefStateShared(await requireReview(reviewId))).ownHeadSha
        },

        /** The review as the page knows it: its title, its refs and its pull request. */
        async info(reviewId: string): Promise<ReviewInfo> {
            return toReviewInfo(await requireReview(reviewId))
        },

        /**
         * The repository on GitHub as `owner/name`, from the address of its `origin` remote. Null when it has no
         * such remote or the remote is not on GitHub.
         */
        async githubRepository(reviewId: string): Promise<string | null> {
            const review = await requireReview(reviewId)
            const address = await runGit(review.repositoryKey, ["remote", "get-url", "origin"]).catch(() => "")
            const match = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\s*$/.exec(address)

            return match ? `${match[1]}/${match[2]}` : null
        },
    }
}

/**
 * Whether one commit is part of another's history. Null when git can't say, which is when it has neither commit.
 */
async function isAncestor(gitDirectory: string, ancestorSha: string, descendantSha: string): Promise<boolean | null> {
    try {
        await runGit(gitDirectory, ["merge-base", "--is-ancestor", ancestorSha, descendantSha])

        return true
    } catch (error) {
        // Git answers "no" with exit code 1. Anything else is a failure to answer.
        return error instanceof CommandError && error.exitCode === 1 ? false : null
    }
}

/** How long a reading of a pull request is reused before GitHub is asked again. */
const PULL_REQUEST_FRESH_MILLISECONDS = 10_000

/**
 * Brings the local copy of a pull request in step with GitHub and says whether anything changed.
 *
 * - New commits on the pull request, or on its base branch, are fetched.
 * - Once it is merged or closed, the review is compared with the base commit GitHub recorded, not with the base
 *   branch, which by then contains the pull request's commits and would leave the review empty.
 */
async function syncWithGitHub(database: Database, review: Review, reading: PullRequestReading): Promise<boolean> {
    const { overview, headSha, baseSha } = reading
    const gitDirectory = review.repositoryKey
    const baseBranchRef = `refs/remotes/origin/${overview.baseBranch}`
    let hasChanged = false

    const [localHead, localBase] = await Promise.all([
        resolveRevision(gitDirectory, review.headRef),
        resolveRevision(gitDirectory, baseBranchRef),
    ])
    // A merged pull request's base branch may be gone, so it is only fetched while the pull request is open.
    const isOpen = overview.state === "open"
    // The local base branch is compared with where the branch is on GitHub now. The base commit GitHub records
    // for the pull request stays where the branch was at the last push: compared with that, a pull request that
    // is behind its base was fetched, and the pages told to read the review again, every time it was looked at.
    const baseTipSha = reading.baseTipSha ?? baseSha
    if (localHead !== headSha || (isOpen && localBase !== baseTipSha)) {
        const headRefspec = `+refs/pull/${overview.number}/head:${review.headRef}`
        const refspecs = isOpen ? [headRefspec, overview.baseBranch] : [headRefspec]
        await runGit(gitDirectory, ["fetch", "--no-tags", "--quiet", "origin", ...refspecs])

        // Only a ref that moved is a change. A fetch that brought nothing must not have the review read again.
        const [fetchedHead, fetchedBase] = await Promise.all([
            resolveRevision(gitDirectory, review.headRef),
            resolveRevision(gitDirectory, baseBranchRef),
        ])
        hasChanged = fetchedHead !== localHead || fetchedBase !== localBase
    }

    // The review is compared with what the pull request is compared with on GitHub. That changes when it is
    // merged or closed, and when it is pointed at another base branch, as GitHub itself does to a stacked pull
    // request once the one below it has landed and its branch is deleted.
    const baseRef = isOpen ? baseBranchRef : await finishedBaseOf(gitDirectory, reading.firstCommitSha, baseSha)
    // A base this tool chose itself is replaced: a branch, or the base commit GitHub recorded, which is what an
    // earlier version pinned a finished pull request to. A base the user gave is left alone.
    const isOwnChoice = review.baseRef.startsWith("refs/remotes/") || review.baseRef === baseSha
    if (isOwnChoice && review.baseRef !== baseRef) {
        await database.review
            .update({ where: { id: review.id }, data: { baseRef } })
            .then(() => (hasChanged = true))
            // Another review of the same pull request already has this base. This one is left as it is.
            .catch(() => undefined)
    }

    return hasChanged
}

/**
 * What a merged or closed pull request is compared with: the commit its oldest commit was made on.
 *
 * The base commit GitHub records for a finished pull request is where its base branch was when it finished. When
 * the pull request was landed by pushing its own commits onto the base branch, that is the pull request's own
 * head, and a review compared with it has no commits at all. The parent of its oldest commit is the base as it
 * was while the pull request was open, whichever way it was landed.
 */
async function finishedBaseOf(
    gitDirectory: string,
    firstCommitSha: string | null,
    recordedBaseSha: string,
): Promise<string> {
    const parent = firstCommitSha ? await resolveRevision(gitDirectory, `${firstCommitSha}^`) : null

    return parent ?? recordedBaseSha
}

function sameRefs(left: RefState, right: RefState): boolean {
    return left.headSha === right.headSha && left.baseSha === right.baseSha && left.ownHeadSha === right.ownHeadSha
}

/**
 * The head a review shows: Claude's changes while there are some that the branch is not at, or the branch's own
 * head. `resultSha` is the changes' head as git resolves it, or null when there are none or git has no such commit.
 */
function shownHead(ownHeadSha: string | null, resultSha: string | null): string | null {
    return resultSha !== null && resultSha !== ownHeadSha ? resultSha : ownHeadSha
}

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text)
    } catch {
        return {}
    }
}

function toReviewInfo(review: Review): ReviewInfo {
    return {
        id: review.id,
        title: review.title,
        kind: review.kind === "pullRequest" ? "pullRequest" : "range",
        repositoryPath: review.repositoryPath,
        baseRef: review.baseRef,
        headRef: review.headRef,
        pullRequestNumber: review.pullRequestNumber,
        pullRequestUrl: review.pullRequestUrl,
        openedAt: review.openedAt.toISOString(),
    }
}

/** The two revisions a selection compares: a commit and its first parent, or the two ends of a range. */
async function selectionRevisions(review: Review, selection: ChangeSelection): Promise<[string, string]> {
    if (selection.kind === "range") {
        return [selection.fromSha, selection.toSha]
    }

    const parents = await runGit(review.repositoryKey, ["rev-list", "--parents", "-n", "1", selection.sha])
    const [sha, firstParent] = parents.trim().split(" ")
    if (!sha) {
        throw new Error(`Commit ${selection.sha} is not in this repository.`)
    }

    return [firstParent ?? (await emptyTree(review.repositoryKey)), sha]
}

async function buildSnapshot(review: Review, refs: RefState): Promise<ReviewSnapshot> {
    const info = toReviewInfo(review)
    const unavailable = (reason: string): ReviewSnapshot => ({ status: "unavailable", review: info, reason })

    // Claude's changes are shown in place of the branch, never without it.
    if (!refs.ownHeadSha || !refs.headSha) {
        return unavailable(`${shortRefName(review.headRef)} no longer exists in this repository.`)
    }
    if (!refs.baseSha) {
        return unavailable(`The base ${shortRefName(review.baseRef)} does not exist in this repository.`)
    }

    try {
        // From the root there is nothing to find a common ancestor with: the range starts at the empty tree.
        const mergeBaseSha =
            review.baseRef === ROOT_BASE
                ? refs.baseSha
                : (await runGit(review.repositoryKey, ["merge-base", refs.baseSha, refs.headSha])).trim()
        const commits = await readCommits(review.repositoryKey, mergeBaseSha, refs.headSha)
        const unpushed =
            refs.ownHeadSha === refs.headSha
                ? null
                : {
                      ownHeadSha: refs.ownHeadSha,
                      chapters: changedChapters(await readOwnCommits(review, refs.baseSha, refs.ownHeadSha), commits),
                  }

        const fingerprint = createHash("sha256")
            .update([mergeBaseSha, ...commits.map((commit) => commit.sha)].join("\n"))
            .digest("hex")
            .slice(0, 16)

        return {
            status: "ready",
            review: info,
            baseSha: refs.baseSha,
            headSha: refs.headSha,
            mergeBaseSha,
            commits,
            fingerprint,
            unpushed,
        }
    } catch (error) {
        return unavailable(error instanceof Error ? error.message : String(error))
    }
}

/** The branch's own commits, oldest first, as `buildSnapshot` reads the commits it shows. */
async function readOwnCommits(review: Review, baseSha: string, ownHeadSha: string): Promise<CommitSummary[]> {
    const mergeBaseSha =
        review.baseRef === ROOT_BASE
            ? baseSha
            : (await runGit(review.repositoryKey, ["merge-base", baseSha, ownHeadSha])).trim()

    return readCommits(review.repositoryKey, mergeBaseSha, ownHeadSha)
}

/** `refs/heads/feature/x` as `feature/x`, `refs/remotes/origin/main` as `origin/main`; anything else unchanged. */
function shortRefName(ref: string): string {
    return ref.replace(/^refs\/(heads|remotes)\//, "")
}

async function resolveTarget(repository: Repository, input: OpenReviewInput): Promise<ResolvedTarget> {
    const target = input.target?.trim() ?? ""

    const pullRequestMatch = /^#?(\d+)$/.exec(target)
    if (pullRequestMatch) {
        return resolvePullRequest(repository, Number(pullRequestMatch[1]))
    }

    const rangeMatch = /^(.+?)\.\.(?!\.)(.+)$/.exec(target)
    if (rangeMatch) {
        const [, baseRef = "", headRef = ""] = rangeMatch

        return { ...localRange(baseRef, headRef), title: `${baseRef}..${headRef}` }
    }

    const headRef = target ? await fullBranchRef(repository, target) : await checkedOutHead(repository)
    const baseRef = input.base ?? (await defaultBaseRef(repository.gitDirectory))
    if (!baseRef) {
        throw new Error(
            "This repository has no default remote branch to compare with. Pass --base <ref>, or --root to start at the first commit.",
        )
    }

    return { ...localRange(baseRef, headRef), title: shortRefName(headRef) }
}

function localRange(baseRef: string, headRef: string): Omit<ResolvedTarget, "title"> {
    return { kind: "range", baseRef, headRef, pullRequestNumber: null, pullRequestUrl: null }
}

/** A branch name as a full ref when such a branch exists, so a tag or SHA of the same name can't shadow it. */
async function fullBranchRef(repository: Repository, name: string): Promise<string> {
    const branchRef = `refs/heads/${name}`
    if (await resolveRevision(repository.gitDirectory, branchRef)) {
        return branchRef
    }
    if (await resolveRevision(repository.gitDirectory, name)) {
        return name
    }

    throw new Error(`There is no branch or revision named ${name} in this repository.`)
}

/**
 * What the checkout is on: its branch, so the review follows new commits, or the commit itself when detached.
 * The branch is recorded by name, because `HEAD` means something different in every worktree.
 */
async function checkedOutHead(repository: Repository): Promise<string> {
    const branchRef = await currentBranchRef(repository.checkoutPath)
    if (branchRef) {
        return branchRef
    }

    const headSha = await runGit(repository.gitDirectory, ["rev-parse", "HEAD"])

    return headSha.trim()
}

/**
 * Looks a pull request up on GitHub and fetches its head into `refs/chapters/pull/<number>`, a ref of this tool's
 * own, so no branch of the user's is touched and no checkout is needed.
 *
 * An open pull request is compared with its base branch as it is now. A merged or closed one is compared with the
 * base commit GitHub recorded, because its commits are already part of the base branch.
 */
async function resolvePullRequest(repository: Repository, number: number): Promise<ResolvedTarget> {
    const fields = "number,title,url,state,baseRefName,baseRefOid,headRefName,commits"
    const output = await runGitHubCli(repository.checkoutPath, ["pr", "view", String(number), "--json", fields])
    const pullRequest = JSON.parse(output) as {
        number: number
        title: string
        url: string
        state: string
        baseRefName: string
        baseRefOid: string
        headRefName: string
        commits: { oid: string }[]
    }

    const headRef = `refs/chapters/pull/${number}`
    await runGit(repository.gitDirectory, [
        "fetch",
        "--no-tags",
        "--quiet",
        "origin",
        `+refs/pull/${number}/head:${headRef}`,
        pullRequest.baseRefName,
    ])

    const isOpen = pullRequest.state === "OPEN"

    return {
        kind: "pullRequest",
        baseRef: isOpen
            ? `refs/remotes/origin/${pullRequest.baseRefName}`
            : await finishedBaseOf(
                  repository.gitDirectory,
                  pullRequest.commits[0]?.oid ?? null,
                  pullRequest.baseRefOid,
              ),
        headRef,
        title: `#${pullRequest.number} ${pullRequest.title}`,
        pullRequestNumber: pullRequest.number,
        pullRequestUrl: pullRequest.url,
    }
}
