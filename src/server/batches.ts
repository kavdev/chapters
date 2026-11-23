/**
 * The most values given to one query as a list. The database takes a limited number of parameters in one
 * statement, and a review of a long-lived branch has more files than that: one of 1,704 files could not be
 * loaded, and took the project view of every other review of its repository down with it.
 */
export const MAX_LISTED_VALUES = 500

/** A list cut into pieces of at most `size`, in its order. */
export function inBatches<Value>(values: readonly Value[], size: number = MAX_LISTED_VALUES): Value[][] {
    const batches: Value[][] = []
    for (let start = 0; start < values.length; start += size) {
        batches.push(values.slice(start, start + size))
    }

    return batches
}
