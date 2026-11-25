import { describe, expect, it } from "vitest"

import {
    dependencyNumbers,
    layersOf,
    placeIn,
    standingOf,
    type PullRequestStack,
    type StackPullRequest,
} from "./stack"

function pullRequest(number: number, changes: Partial<StackPullRequest> = {}): StackPullRequest {
    return {
        number,
        title: `Pull request ${number}`,
        url: "",
        headBranch: `feature/${number}`,
        state: "open",
        isApproved: false,
        hasChangesRequested: false,
        hasConflicts: false,
        checks: "passed",
        review: null,
        ...changes,
    }
}

function stackOf(...pullRequests: StackPullRequest[]): PullRequestStack {
    return { number: 1, baseBranch: "main", pullRequests }
}

describe("standingOf", () => {
    it("is landed once merged, whatever else is true of it", () => {
        expect(standingOf(pullRequest(1, { state: "merged", hasConflicts: true }))).toBe("landed")
    })

    it("is ready when approved with no check failed or running", () => {
        expect(standingOf(pullRequest(1, { isApproved: true }))).toBe("ready")
        expect(standingOf(pullRequest(1, { isApproved: true, checks: null }))).toBe("ready")
        expect(standingOf(pullRequest(1, { isApproved: true, checks: "pending" }))).toBe("waiting")
        expect(standingOf(pullRequest(1, { isApproved: true, state: "draft" }))).toBe("waiting")
    })

    it("is in trouble on a failed check, a conflict, changes requested, or when closed", () => {
        expect(standingOf(pullRequest(1, { isApproved: true, checks: "failed" }))).toBe("trouble")
        expect(standingOf(pullRequest(1, { hasConflicts: true }))).toBe("trouble")
        expect(standingOf(pullRequest(1, { hasChangesRequested: true }))).toBe("trouble")
        expect(standingOf(pullRequest(1, { state: "closed" }))).toBe("trouble")
    })
})

describe("layersOf", () => {
    const stack = stackOf(
        pullRequest(1, { state: "merged" }),
        pullRequest(2, { isApproved: true }),
        pullRequest(3),
        pullRequest(4, { checks: "failed" }),
        pullRequest(5),
    )

    it("takes the worst standing on each side of the pull request", () => {
        expect(layersOf(stack, 3)).toEqual({ above: "trouble", here: "waiting", below: "good" })
        expect(layersOf(stack, 5)).toEqual({ above: "none", here: "waiting", below: "trouble" })
        expect(layersOf(stack, 1)).toEqual({ above: "trouble", here: "good", below: "none" })
    })

    it("is null for a pull request the stack does not hold", () => {
        expect(layersOf(stack, 9)).toBeNull()
    })
})

describe("placeIn", () => {
    const stack = stackOf(pullRequest(1), pullRequest(2, { state: "merged" }), pullRequest(3), pullRequest(4))

    it("counts from the bottom and names the neighbours", () => {
        const place = placeIn(stack, 3)

        expect(place?.position).toBe(3)
        expect(place?.below?.number).toBe(2)
        expect(place?.above?.number).toBe(4)
    })

    it("waits on the nearest pull request below that has yet to land", () => {
        expect(placeIn(stack, 3)?.waitsOn?.number).toBe(1)
        expect(placeIn(stack, 1)?.waitsOn).toBeNull()
    })

    it("offers the nearest pull request above that has yet to land", () => {
        expect(placeIn(stack, 1)?.next?.number).toBe(3)
        expect(placeIn(stack, 4)?.next).toBeNull()
    })
})

describe("dependencyNumbers", () => {
    it("reads the pull requests a 'Depends on' line names, once each and in order", () => {
        expect(dependencyNumbers("Depends on #6812\n\n## Why\n\nSee #7000 for more.")).toEqual([6812])
        expect(dependencyNumbers("- **Depends on** #12, #14 and #12")).toEqual([12, 14])
        expect(dependencyNumbers("# Depends on #6627\n\n## Why")).toEqual([6627])
        expect(dependencyNumbers("depends on https://github.com/acme/app/pull/77")).toEqual([77])
    })

    it("finds none in a description that names none, or only mentions one in passing", () => {
        expect(dependencyNumbers("")).toEqual([])
        expect(dependencyNumbers("This depends on #12 being right.")).toEqual([])
        expect(dependencyNumbers("Depends on the new index.")).toEqual([])
    })
})
