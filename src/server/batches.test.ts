import { describe, expect, it } from "vitest"

import { inBatches, MAX_LISTED_VALUES } from "./batches"

describe("inBatches", () => {
    it("cuts a list into pieces of the size, the last one shorter, in order", () => {
        expect(inBatches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    })

    it("gives no piece for an empty list, and one for a list that fits", () => {
        expect(inBatches([], 2)).toEqual([])
        expect(inBatches([1, 2], 2)).toEqual([[1, 2]])
    })

    it("keeps a review of 1,704 files within what one query takes", () => {
        const batches = inBatches(Array.from({ length: 1704 }, (_unused, position) => `file-${position}`))

        expect(batches.map((batch) => batch.length)).toEqual([500, 500, 500, 204])
        expect(Math.max(...batches.map((batch) => batch.length))).toBeLessThanOrEqual(MAX_LISTED_VALUES)
    })
})
