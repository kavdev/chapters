import { createHash, randomBytes } from "node:crypto"

import { TRPCError } from "@trpc/server"

import {
    ROOT_BASE,
    type ChangeSelection,
    type ReviewInfo,
    type ReviewSnapshot,
    type ViewState,
} from "../shared/review"
import { DEFAULT_VIEW_STATE, viewStateSchema } from "../shared/review.schema"

import type { Database } from "./database"
import { openCommitInEditor } from "./editor"
import type { EventBus } from "./events"
import type { Review } from "./generated/prisma/client"
import { readChangeSet, readCommits, readFileAtRevision, readFilePatch } from "./git/changes"
import {
    currentBranchRef,
    defaultBaseRef,
    emptyTree,
    resolveRepository,
    resolveRevision,
    resolveRevisions,
    type Repository,
} from "./git/repository"
import { runGit } from "./git/run"
import { searchCommit, type SearchResult } from "./git/search"
import { watchRepository } from "./git/watch"

export type OpenReviewInput = {
    /** A directory inside the repository's checkout, usually where the command was run. */
    directory: string
    /** A branch, or `BASE..HEAD`. Empty means the current branch. */
    target?: string
    /** What the head is compared with. Defaults to the remote's default branch. */
    base?: string
    title?: string
}

type ResolvedTarget = {
    baseRef: string
    headRef: string
    title: string
}

/** The head and base a review's snapshot was last read at. */
type RefState = { headSha: string | null; baseSha: string | null }

export type ReviewService = ReturnType<typeof createReviewService>

export function createReviewService(database: Database, events: EventBus) {
    /** The latest snapshot of each review, kept until its head or base moves. */
    const snapshots = new Map<string, { refs: RefState; snapshot: ReviewSnapshot }>()
    /** The ref state pages were last told about, so one move is announced once. */
    const announced = new Map<string, RefState>()
    const watchedRepositories = new Set<string>()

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
     * A review's head and base as they are now. A page asks for a review's commits, marks and
     * guides at once, and each of those needs this: they share one reading instead of each starting its own.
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
        const [headSha, baseSha] = await Promise.all([
            resolveRevision(review.repositoryKey, review.headRef),
            review.baseRef === ROOT_BASE
                ? emptyTree(review.repositoryKey)
                : resolveRevision(review.repositoryKey, review.baseRef),
        ])

        return { headSha, baseSha }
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
        // the server does, and one process for each ref of each review added up to hundreds each time.
        const rootRevision = await emptyTree(gitDirectory)
        const refs = reviews.flatMap((review) => [
            review.headRef,
            review.baseRef === ROOT_BASE ? "HEAD" : review.baseRef,
        ])
        const shas = await resolveRevisions(gitDirectory, refs)

        for (const [position, review] of reviews.entries()) {
            const known = announced.get(review.id)
            if (!known) {
                continue
            }

            const current: RefState = {
                headSha: shas[position * 2] ?? null,
                baseSha: review.baseRef === ROOT_BASE ? rootRevision : (shas[position * 2 + 1] ?? null),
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
                kind: "range",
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
            const review = await requireReview(reviewId)
            ensureWatching(review.repositoryKey)

            const refs = await readRefStateShared(review)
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

        async repositoryKey(reviewId: string): Promise<string> {
            return (await requireReview(reviewId)).repositoryKey
        },
    }
}

function sameRefs(left: RefState, right: RefState): boolean {
    return left.headSha === right.headSha && left.baseSha === right.baseSha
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
        repositoryPath: review.repositoryPath,
        baseRef: review.baseRef,
        headRef: review.headRef,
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

    if (!refs.headSha) {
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
        }
    } catch (error) {
        return unavailable(error instanceof Error ? error.message : String(error))
    }
}

/** `refs/heads/feature/x` as `feature/x`, `refs/remotes/origin/main` as `origin/main`; anything else unchanged. */
function shortRefName(ref: string): string {
    return ref.replace(/^refs\/(heads|remotes)\//, "")
}

async function resolveTarget(repository: Repository, input: OpenReviewInput): Promise<ResolvedTarget> {
    const target = input.target?.trim() ?? ""

    const rangeMatch = /^(.+?)\.\.(?!\.)(.+)$/.exec(target)
    if (rangeMatch) {
        const [, baseRef = "", headRef = ""] = rangeMatch

        return { baseRef, headRef, title: `${baseRef}..${headRef}` }
    }

    const headRef = target ? await fullBranchRef(repository, target) : await checkedOutHead(repository)
    const baseRef = input.base ?? (await defaultBaseRef(repository.gitDirectory))
    if (!baseRef) {
        throw new Error(
            "This repository has no default remote branch to compare with. Pass --base <ref>, or --root to start at the first commit.",
        )
    }

    return { baseRef, headRef, title: shortRefName(headRef) }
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
