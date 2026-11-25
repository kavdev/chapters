import { dependencyNumbers, type Dependency, type PullRequestStack, type StackPullRequest } from "../shared/stack"

import { readChapterReviews } from "./chapterReviews"
import type { Database } from "./database"
import { defaultBaseRef } from "./git/repository"
import { readPullRequestOfBranch, readPullRequestsByNumber, readStack, type StackReading } from "./github/stacks"
import { keep, type Kept } from "./keep"
import type { MarkService } from "./marks"
import type { ReviewService } from "./reviews"

/** How long a stack read from GitHub is reused. The page asks again every minute. */
const STACK_FRESH_MILLISECONDS = 20_000

export type StackService = ReturnType<typeof createStackService>

/**
 * The GitHub stack a review's pull request is part of: the pull requests under and over it, where each stands
 * on GitHub, and how far the reader's review of each is here.
 */
export function createStackService(database: Database, reviews: ReviewService, marks: MarkService) {
    const readings = new Map<string, Kept<StackReading | null>>()
    const dependencyReadings = new Map<
        string,
        Kept<{ pullRequest: Omit<StackPullRequest, "review">; isBase: boolean; isNamed: boolean }[]>
    >()

    return {
        /** Null for a review that is not of a pull request, and for a pull request that is in no stack. */
        async forReview(reviewId: string): Promise<PullRequestStack | null> {
            const place = await reviews.pullRequestPlace(reviewId)
            if (!place) {
                return null
            }

            const reading = await keep(readings, `${place.repository}/${place.number}`, STACK_FRESH_MILLISECONDS, () =>
                readStack(place.repository, place.number),
            )
            if (!reading) {
                return null
            }

            const progress = await readChapterReviews(
                database,
                reviews,
                marks,
                await reviews.repositoryKey(reviewId),
                reading.pullRequests.map((pullRequest) => pullRequest.number),
            )

            return {
                ...reading,
                pullRequests: reading.pullRequests.map((pullRequest) => ({
                    ...pullRequest,
                    review: progress[String(pullRequest.number)] ?? null,
                })),
            }
        },

        /**
         * The pull requests a review's pull request waits on with no GitHub stack between them:
         *
         * - the open one whose branch is its base, unless the base is the repository's default branch, which is
         *   no pull request's. In a GitHub stack this is not looked for: the stack already says what is below.
         * - the ones its description names in a "Depends on #12" line, until they have landed. These are read
         *   whether or not there is a stack.
         *
         * One that is both is listed once, marked as both. Nothing is followed further: not what those are built
         * on in turn, nor what is built on this one. Empty for a review that is not of an open pull request.
         */
        async dependencies(reviewId: string): Promise<Dependency[]> {
            const place = await reviews.pullRequestPlace(reviewId)
            const overview = place ? await reviews.lastPullRequest(reviewId) : null
            if (!place || overview?.state !== "open") {
                return []
            }

            const repositoryKey = await reviews.repositoryKey(reviewId)
            const defaultBase = await defaultBaseRef(repositoryKey)
            const isOnDefaultBranch = defaultBase?.endsWith(`/${overview.baseBranch}`) ?? false
            const named = dependencyNumbers(overview.body).filter((number) => number !== place.number)
            // The page asks for the stack first, so this is the reading it was just given, not a new request.
            const stack = await keep(readings, `${place.repository}/${place.number}`, STACK_FRESH_MILLISECONDS, () =>
                readStack(place.repository, place.number),
            ).catch(() => null)
            const looksForBase = !isOnDefaultBranch && stack === null
            if (!looksForBase && named.length === 0) {
                return []
            }

            const found = await keep(
                dependencyReadings,
                `${place.repository} ${looksForBase ? overview.baseBranch : ""} ${named.join(",")}`,
                STACK_FRESH_MILLISECONDS,
                async () => {
                    const [base, byNumber] = await Promise.all([
                        looksForBase ? readPullRequestOfBranch(place.repository, overview.baseBranch) : null,
                        readPullRequestsByNumber(place.repository, named),
                    ])
                    const others = byNumber.filter(
                        (pullRequest) => pullRequest.number !== base?.number && pullRequest.state !== "merged",
                    )

                    return [
                        ...(base ? [{ pullRequest: base, isBase: true, isNamed: named.includes(base.number) }] : []),
                        ...others.map((pullRequest) => ({ pullRequest, isBase: false, isNamed: true })),
                    ]
                },
            )
            if (found.length === 0) {
                return []
            }

            const progress = await readChapterReviews(
                database,
                reviews,
                marks,
                repositoryKey,
                found.map((each) => each.pullRequest.number),
            )

            return found.map((each) => ({
                isBase: each.isBase,
                isNamed: each.isNamed,
                pullRequest: { ...each.pullRequest, review: progress[String(each.pullRequest.number)] ?? null },
            }))
        },
    }
}
