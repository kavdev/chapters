import type { FileMark } from "../shared/review"

import { inBatches } from "./batches"
import type { Database } from "./database"
import type { EventBus } from "./events"

export type MarkService = ReturnType<typeof createMarkService>

/**
 * Reviewed marks. A mark belongs to a repository, a path and the content of a diff, so the same change is marked
 * wherever it shows up: on a local branch, in the pull request opened from it, and after a rebase.
 */
export function createMarkService(database: Database, events: EventBus) {
    return {
        /** Every mark on the given paths, including marks of older versions of their diffs. */
        async list(repositoryKey: string, paths: readonly string[]): Promise<FileMark[]> {
            // A few hundred paths at a time: one query does not take the paths of a very large review.
            const found = await Promise.all(
                inBatches(paths).map((batch) =>
                    database.fileMark.findMany({ where: { repositoryKey, path: { in: batch } } }),
                ),
            )
            // Oldest first across all of them, since a later mark of a file counts over an earlier one.
            const marks = found.flat().sort((left, right) => left.markedAt.getTime() - right.markedAt.getTime())

            return marks.map((mark) => ({
                path: mark.path,
                diffKey: mark.diffKey,
                commitSubject: mark.commitSubject,
                commitSha: mark.commitSha,
            }))
        },

        /** Marks the given diffs as reviewed, or removes their marks. */
        async set(repositoryKey: string, marks: readonly FileMark[], reviewed: boolean): Promise<void> {
            await database.$transaction(
                marks.map((mark) => {
                    const identity = { repositoryKey, path: mark.path, diffKey: mark.diffKey }
                    const details = { commitSubject: mark.commitSubject, commitSha: mark.commitSha }

                    return reviewed
                        ? database.fileMark.upsert({
                              where: { repositoryKey_path_diffKey: identity },
                              create: { ...identity, ...details },
                              update: { ...details, markedAt: new Date() },
                          })
                        : database.fileMark.deleteMany({ where: identity })
                }),
            )

            events.publish({ type: "marksChanged", repositoryKey })
        },
    }
}
