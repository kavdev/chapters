import type { ChapterReview } from "../shared/project"
import { buildMarkIndex, reviewProgress } from "../shared/reviewState"

import type { Database } from "./database"
import type { MarkService } from "./marks"
import type { ReviewService } from "./reviews"

/**
 * The reader's progress in each review of a pull request in the repository, by pull request number. With
 * `numbers`, only those pull requests are looked at.
 */
export async function readChapterReviews(
    database: Database,
    reviews: ReviewService,
    marks: MarkService,
    repositoryKey: string,
    numbers?: readonly number[],
): Promise<Record<string, ChapterReview>> {
    const rows = await database.review.findMany({
        where: { repositoryKey, pullRequestNumber: numbers ? { in: [...numbers] } : { not: null } },
    })
    const progress: Record<string, ChapterReview> = {}

    for (const row of rows) {
        const snapshot = await reviews.snapshot(row.id).catch(() => null)
        if (snapshot?.status !== "ready") {
            continue
        }

        const paths = [...new Set(snapshot.commits.flatMap((commit) => commit.files.map((file) => file.path)))]
        const { reviewed, total } = reviewProgress(buildMarkIndex(await marks.list(repositoryKey, paths)), snapshot)
        progress[String(row.pullRequestNumber)] = { reviewId: row.id, reviewed, total }
    }

    return progress
}
