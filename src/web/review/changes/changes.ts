import { canBeActedOn, type ChangeState, type PushPlan } from "../../../shared/change"
import { threadState, type Note } from "../../../shared/note"
import { count } from "../../format"

/** The notes Claude can be given to act on, in the order they came in. */
export function actionableNotes(notes: readonly Note[]): Note[] {
    return notes.filter(canBeActedOn)
}

/**
 * Why Claude cannot be asked to make the changes right now, in the words of the button that asks, or null when it
 * can. The changes are made once every decision is taken, so a thread that still waits on the reader, or that
 * Claude is still replying under, holds them all back.
 */
export function whyNotStartable(notes: readonly Note[], state: ChangeState | null): string | null {
    if (state?.status === "running") {
        return "Claude is making the changes."
    }
    if (state?.status === "pushed") {
        return "The changes were pushed, and the review waits for the branch to show them."
    }

    const states = notes.map(threadState)
    const waiting = states.filter((each) => each === "waiting").length
    if (waiting > 0) {
        return waiting === 1 ? "1 thread still waits on you." : `${waiting} threads still wait on you.`
    }
    if (states.includes("replying")) {
        return "Claude is still replying under a note."
    }

    return actionableNotes(notes).length === 0 ? "No note waits to be acted on." : null
}

/** What a push does, in the words of its button: "Push 2 commits", or "Push and replace 3 commits" for a rewrite. */
export function pushLabel(plan: Pick<PushPlan, "commits" | "replaced">): string {
    return plan.replaced.length === 0
        ? `Push ${count(plan.commits.length, "commit", "commits")}`
        : `Push and replace ${count(plan.replaced.length, "commit", "commits")}`
}

/**
 * Why Claude's changes cannot be put where the plan would put them, or null when they can: a pull request that
 * is closed or whose branch is a fork's, a review of commits on no branch, or a branch that has moved since the
 * changes were made, which they would no longer sit on.
 */
export function whyNotPushable(plan: PushPlan): string | null {
    if (plan.target.kind === "none") {
        return plan.target.reason
    }
    if (!plan.hasBranchMoved) {
        return null
    }

    return plan.target.kind === "pullRequest"
        ? "The branch has moved on GitHub since Claude made these changes, so they no longer sit on it. Discard them, and have them made again on the branch as it is now."
        : "The branch has moved since Claude made these changes. Moving it to them would drop what it has gained. Discard them, and have them made again on the branch as it is now."
}
