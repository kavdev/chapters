import type { PullRequestStack, StackPullRequest } from "./stack.schema"

// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
export type { Dependency, PullRequestStack, StackPullRequest } from "./stack.schema"

/**
 * Where a pull request stands on its way in:
 *
 * - `landed`: merged.
 * - `ready`: approved, with no check failed or still running.
 * - `trouble`: something has to be fixed first: a failed check, a conflict, changes requested, or it was closed.
 * - `waiting`: everything else, which is a review or a check that has yet to happen.
 */
export type Standing = "landed" | "ready" | "waiting" | "trouble"

export function standingOf(pullRequest: StackPullRequest): Standing {
    if (pullRequest.state === "merged") {
        return "landed"
    }
    if (
        pullRequest.state === "closed" ||
        pullRequest.hasConflicts ||
        pullRequest.hasChangesRequested ||
        pullRequest.checks === "failed"
    ) {
        return "trouble"
    }

    return pullRequest.isApproved && pullRequest.state === "open" && pullRequest.checks !== "pending"
        ? "ready"
        : "waiting"
}

/** What one layer of the stack's icon says: `none` is a layer with no pull request in it. */
export type LayerState = "good" | "waiting" | "trouble" | "none"

/** The stack as seen from one of its pull requests: those above it, itself, and those below it. */
export type StackLayers = { above: LayerState; here: LayerState; below: LayerState }

/** The worst of some pull requests' standings. Trouble anywhere counts before anything still waited on. */
function layerOf(pullRequests: readonly StackPullRequest[]): LayerState {
    const standings = pullRequests.map(standingOf)
    if (standings.length === 0) {
        return "none"
    }
    if (standings.includes("trouble")) {
        return "trouble"
    }

    return standings.includes("waiting") ? "waiting" : "good"
}

/** The three layers of a stack around the pull request of a number. Null when the stack does not hold it. */
export function layersOf(stack: PullRequestStack, number: number): StackLayers | null {
    const position = stack.pullRequests.findIndex((pullRequest) => pullRequest.number === number)
    if (position === -1) {
        return null
    }

    return {
        above: layerOf(stack.pullRequests.slice(position + 1)),
        here: layerOf(stack.pullRequests.slice(position, position + 1)),
        below: layerOf(stack.pullRequests.slice(0, position)),
    }
}

/** A pull request's neighbours in its stack. */
export type StackPlace = {
    /** Counted from the bottom, starting at 1. */
    position: number
    /** The pull requests right above and right below, whatever their state. */
    above: StackPullRequest | null
    below: StackPullRequest | null
    /** The nearest one below that has yet to land. This pull request can't land before it. */
    waitsOn: StackPullRequest | null
    /** The nearest one above that has yet to land: the next to review once this one is in. */
    next: StackPullRequest | null
}

function isYetToLand(pullRequest: StackPullRequest): boolean {
    return pullRequest.state === "open" || pullRequest.state === "draft"
}

/** Where the pull request of a number is in a stack. Null when the stack does not hold it. */
export function placeIn(stack: PullRequestStack, number: number): StackPlace | null {
    const position = stack.pullRequests.findIndex((pullRequest) => pullRequest.number === number)
    if (position === -1) {
        return null
    }

    return {
        position: position + 1,
        above: stack.pullRequests[position + 1] ?? null,
        below: stack.pullRequests[position - 1] ?? null,
        waitsOn: stack.pullRequests.slice(0, position).findLast(isYetToLand) ?? null,
        next: stack.pullRequests.slice(position + 1).find(isYetToLand) ?? null,
    }
}

/**
 * The pull requests a description says it depends on, by number, in the order they are named. A line counts
 * when it starts with "Depends on", heading mark, list mark or emphasis aside, and what follows names pull
 * requests of the same repository as `#12` or by their address.
 */
export function dependencyNumbers(body: string): number[] {
    const numbers: number[] = []
    for (const line of body.split("\n")) {
        const named = /^[\s>#*_-]*depends\s+on\b(.*)$/i.exec(line)?.[1] ?? ""
        for (const match of named.matchAll(/(?:#|\/pull\/)(\d+)\b/g)) {
            const number = Number(match[1])
            if (!numbers.includes(number)) {
                numbers.push(number)
            }
        }
    }

    return numbers
}
