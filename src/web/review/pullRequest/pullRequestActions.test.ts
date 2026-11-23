import { describe, expect, it } from "vitest"

import type { RegisteredAction } from "../../../shared/action"
import type { PullRequestOverview } from "../../../shared/pullRequest"

import { actionsOf, approvalStateOf, landBlocker } from "./pullRequestActions"

function overviewOf(changes: Partial<PullRequestOverview> = {}): PullRequestOverview {
    return {
        number: 12,
        title: "Added a thing.",
        url: "https://github.com/owner/name/pull/12",
        repository: "owner/name",
        linearReviewUrl: null,
        body: "",
        author: "someone",
        isOwn: false,
        isApprovedByViewer: false,
        canApprove: true,
        state: "open",
        isDraft: false,
        baseBranch: "main",
        headBranch: "feature/thing",
        isBehindBase: false,
        hasConflicts: false,
        reviewDecision: "reviewRequired",
        reviews: [],
        requestedReviewers: [],
        checks: [],
        conversation: [],
        labels: [],
        ...changes,
    }
}

function registeredOf(changes: Partial<RegisteredAction> & Pick<RegisteredAction, "name">): RegisteredAction {
    return {
        label: changes.name,
        command: `/${changes.name}`,
        description: null,
        stage: null,
        repository: null,
        ...changes,
    }
}

/** An action for each stage, as the README registers them. */
const REGISTERED = [
    registeredOf({ name: "pr-review", label: "PR review", command: "/pr-review {number}", stage: "start" }),
    registeredOf({ name: "catch-up", label: "Catch up", stage: "catch-up" }),
    registeredOf({ name: "land", label: "Land", stage: "land" }),
]

/** An action's key without the prefix of a registered one: `land` for `registered:land`. */
function nameOf(key: string | null): string | null {
    return key?.replace(/^registered:/, "") ?? null
}

function nextOf(
    overview: PullRequestOverview,
    reviewed: number,
    registered: readonly RegisteredAction[] = REGISTERED,
): { next: string | null; reasons: Record<string, string | null> } {
    const approval = approvalStateOf(overview, false, false)
    const { actions, next } = actionsOf({ overview, approval, registered, reviewed, total: 10, isStale: false })

    return {
        next: nameOf(next),
        reasons: Object.fromEntries(actions.map((action) => [nameOf(action.key), action.reason])),
    }
}

describe("actionsOf", () => {
    it("starts a pull request with no file reviewed with the start action, even one that is behind", () => {
        expect(nextOf(overviewOf({ isBehindBase: true }), 0).next).toBe("pr-review")
        expect(nextOf(overviewOf(), 1).next).toBe("approve")
    })

    it("does not start an approved pull request again", () => {
        expect(nextOf(overviewOf({ isApprovedByViewer: true }), 0).next).toBe("land")
    })

    it("catches up a pull request that is behind or in conflict before anything else", () => {
        expect(nextOf(overviewOf({ isBehindBase: true }), 4).next).toBe("catch-up")
        expect(nextOf(overviewOf({ hasConflicts: true, isApprovedByViewer: true }), 10).next).toBe("catch-up")
    })

    it("lands an approved pull request", () => {
        const { next, reasons } = nextOf(overviewOf({ isApprovedByViewer: true }), 10)

        expect(next).toBe("land")
        expect(reasons.land).toBeNull()
        expect(reasons["catch-up"]).toBe("Already up to date with main.")
    })

    it("fills in the pull request's number, branches and address, and says what a press copies", () => {
        const overview = overviewOf()
        const approval = approvalStateOf(overview, false, false)
        const command = "/look {number} {branch} {base} {url} {other}"
        const registered = [
            registeredOf({ name: "look", command }),
            registeredOf({ name: "described", description: "Paste it into the agent's thread." }),
        ]
        const { actions } = actionsOf({
            overview,
            approval,
            registered,
            reviewed: 0,
            total: 1,
            isStale: false,
        })

        expect(actions.find((action) => action.key === "registered:look")).toMatchObject({
            command: "/look 12 feature/thing main https://github.com/owner/name/pull/12 {other}",
            note: "Copies /look 12 feature/thing main https://github.com/owner/name/pull/12 {other}",
        })
        expect(actions.find((action) => action.key === "registered:described")?.note).toBe(
            "Paste it into the agent's thread.",
        )
    })

    it("lists the actions by stage, approving among them, and those of no stage last", () => {
        const overview = overviewOf()
        const approval = approvalStateOf(overview, false, false)
        const registered = [registeredOf({ name: "anything" }), ...[...REGISTERED].reverse()]
        const { actions } = actionsOf({
            overview,
            approval,
            registered,
            reviewed: 1,
            total: 1,
            isStale: false,
        })

        expect(actions.map((action) => nameOf(action.key))).toEqual([
            "pr-review",
            "catch-up",
            "approve",
            "land",
            "anything",
        ])
    })

    it("offers approving alone when nothing is registered, and as done once it is approved", () => {
        expect(nextOf(overviewOf({ isBehindBase: true }), 0, [])).toEqual({
            next: "approve",
            reasons: { approve: null },
        })
        expect(nextOf(overviewOf({ isApprovedByViewer: true }), 10, []).next).toBe("approve")
    })

    it("passes over a step with no action registered for it", () => {
        const withoutCatchUp = REGISTERED.filter((action) => action.stage !== "catch-up")

        expect(nextOf(overviewOf({ isBehindBase: true }), 4, withoutCatchUp).next).toBe("approve")
    })

    it("leaves approving out when GitHub won't take an approval from the user", () => {
        const { next, reasons } = nextOf(overviewOf({ canApprove: false }), 4)

        expect(Object.keys(reasons)).toEqual(["pr-review", "catch-up", "land"])
        expect(next).toBe("land")
        expect(reasons.land).toBe("Not approved yet.")
        expect(nextOf(overviewOf({ canApprove: false }), 4, [])).toEqual({ next: null, reasons: {} })
    })

    it("lets nothing be done while the last reading is on screen", () => {
        const overview = overviewOf({ isBehindBase: true })
        const approval = approvalStateOf(overview, false, true)
        const { actions } = actionsOf({
            overview,
            approval,
            registered: REGISTERED,
            reviewed: 0,
            total: 1,
            isStale: true,
        })

        expect(actions.every((action) => action.reason !== null)).toBe(true)
    })
})

describe("landBlocker", () => {
    it("needs the approval", () => {
        expect(landBlocker(overviewOf())).toBe("Not approved yet.")
    })
})
