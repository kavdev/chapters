import { fillCommand, type ActionStage, type RegisteredAction } from "../../../shared/action"
import { approvalBlockers, areChecksGreen, isApproved, type PullRequestOverview } from "../../../shared/pullRequest"
import type { Dependency, StackPlace } from "../../../shared/stack"

/**
 * Where approving stands: what the button says, and why it can't be pressed when it can't. A null reason means
 * it can.
 */
type ApprovalState = { label: string; isDone: boolean; reason: string | null }

/** Why nothing can be done with a pull request while its last reading is on screen. */
const STALE_REASON = "Checking GitHub for where the pull request stands now…"

export function approvalStateOf(
    overview: PullRequestOverview,
    hasJustAsked: boolean,
    isStale: boolean,
): ApprovalState {
    if (isStale) {
        return { label: "Approve", isDone: false, reason: STALE_REASON }
    }
    if (overview.isApprovedByViewer) {
        const reason = overview.isOwn ? "This pull request is approved." : "You approved this pull request."

        return { label: "Approved", isDone: true, reason }
    }
    if (hasJustAsked) {
        const reason = overview.isOwn
            ? "The /approve comment is posted. The approval shows here once the bot has acted on it."
            : "Your approval is submitted."

        return { label: "Approve", isDone: false, reason }
    }
    if (overview.isDraft) {
        return {
            label: "Approve",
            isDone: false,
            reason: "A draft can't be approved. Mark it ready for review first.",
        }
    }

    return { label: "Approve", isDone: false, reason: null }
}

/**
 * Why the branch can't be landed yet, or null when it can. In a stack the pull request below lands first. Then
 * it needs the approval and green checks.
 */
export function landBlocker(overview: PullRequestOverview, place: StackPlace | null): string | null {
    if (place?.waitsOn) {
        return `#${place.waitsOn.number} is below it in the stack and lands first.`
    }
    if (!isApproved(overview)) {
        return "Not approved yet."
    }
    if (!areChecksGreen(overview.checks)) {
        return approvalBlockers(overview, 0, 0).join(" ")
    }

    return null
}

/** The key of approving, which is built in. A registered action's key is `registered:` and its name. */
export const APPROVE_KEY = "approve"

/**
 * What can be done with an open pull request:
 *
 * - Approving, which asks first, in a dialog that lists what is not ready. It is offered when GitHub takes an
 *   approval from the user.
 * - The actions registered with `chapters action add`. Each copies a command, to be pasted wherever the user's
 *   agent works on the pull request. Nothing runs here.
 */
export type PullRequestAction = {
    key: string
    label: string
    /** The command a press copies. Null for approving. */
    command: string | null
    /** True for an approval that is already on the pull request. */
    isDone: boolean
    /** Why it can't be used right now. Null when it can. */
    reason: string | null
    /** What a press does, or what stands in its way: the line under it in the menu. */
    note: string
}

export type PullRequestActions = {
    /** The actions, in the order a pull request goes through them: start, catch up, approve, land, then the rest. */
    actions: PullRequestAction[]
    /** The key of the one to do next, which is the button; the others are in its menu. Null when there is none. */
    next: string | null
}

/** Where approving and each stage of registered action stand in the menu. Actions of no stage come last. */
const MENU_ORDER: (ActionStage | typeof APPROVE_KEY | null)[] = ["start", "catch-up", APPROVE_KEY, "land", null]

function keyOf(action: RegisteredAction): string {
    return `registered:${action.name}`
}

/** The text with a full stop at its end, so another sentence can follow it. */
export function asSentence(text: string): string {
    return /[.!?]$/.test(text) ? text : `${text}.`
}

/**
 * The actions of an open pull request, and which of them comes next:
 *
 * 1. One with no file reviewed yet, and no approval, starts with the first action of the start stage, which can
 *    catch the branch up by itself.
 * 2. One that is behind its base, or in conflict with it, is caught up.
 * 3. One that is not approved is approved.
 * 4. An approved one is landed.
 *
 * A step with no action to take it is passed over. When none is left, the approval is the button, as done or
 * not, or else the first action there is.
 */
export function actionsOf(input: {
    overview: PullRequestOverview
    approval: ApprovalState
    /** The actions registered for the pull request's repository, in the order they were registered. */
    registered: readonly RegisteredAction[]
    /** How many of the review's files are marked as reviewed. */
    reviewed: number
    total: number
    /** Where the pull request is in its GitHub stack. Null for one that is in none. */
    place: StackPlace | null
    /**
     * The pull requests this one waits on with no GitHub stack between them. Landing is not held back for them,
     * since nothing but a branch or a line of the description ties them together. The menu says what landing
     * does while one of them has yet to land.
     */
    dependencies?: readonly Dependency[]
    isStale: boolean
}): PullRequestActions {
    const { overview, approval, registered, place, isStale } = input
    const dependencies = input.dependencies ?? []
    const builtOn = dependencies.find((each) => each.isBase)?.pullRequest ?? null
    const awaited = dependencies.filter((each) => each.isNamed).map((each) => `#${each.pullRequest.number}`)
    const needsCatchUp = overview.isBehindBase || overview.hasConflicts
    const blockers = approvalBlockers(overview, input.reviewed, input.total)
    // In a stack the base is the branch of the pull request below, which is better known by its number.
    const below = place?.below ?? builtOn
    const base = below?.headBranch === overview.baseBranch ? `#${below.number}` : overview.baseBranch
    const values = {
        number: String(overview.number),
        branch: overview.headBranch,
        base: overview.baseBranch,
        url: overview.url,
    }
    // What landing does while a pull request this one waits on has yet to land.
    const landingNote = builtOn
        ? `#${builtOn.number} has not landed, so this lands on its branch, not past it.`
        : awaited.length > 0
          ? `${awaited.join(", ")}, which it depends on, ${awaited.length === 1 ? "has" : "have"} not landed.`
          : null

    function reasonFor(stage: ActionStage | null): string | null {
        if (isStale) {
            return STALE_REASON
        }
        if (stage === "catch-up") {
            return needsCatchUp ? null : `Already up to date with ${base}.`
        }

        return stage === "land" ? landBlocker(overview, place) : null
    }

    function actionOf(action: RegisteredAction): PullRequestAction {
        const command = fillCommand(action.command, values)
        const note = action.description ?? `Copies ${command}`

        return {
            key: keyOf(action),
            label: action.label,
            command,
            isDone: false,
            reason: reasonFor(action.stage),
            note: action.stage === "land" && landingNote ? `${asSentence(note)} ${landingNote}` : note,
        }
    }

    const approve: PullRequestAction | null = overview.canApprove
        ? {
              key: APPROVE_KEY,
              isDone: approval.isDone,
              label: approval.label,
              command: null,
              reason: approval.reason,
              note: blockers.length > 0 ? blockers.join(" ") : "Every file is reviewed and the checks are green.",
          }
        : null

    const actions = MENU_ORDER.flatMap((slot) =>
        slot === APPROVE_KEY
            ? approve
                ? [approve]
                : []
            : registered.filter((action) => action.stage === slot).map(actionOf),
    )

    const firstOf = (stage: ActionStage): string | null => {
        const action = registered.find((candidate) => candidate.stage === stage)

        return action ? keyOf(action) : null
    }
    const start = firstOf("start")
    const catchUp = firstOf("catch-up")
    const isUnstarted = input.total > 0 && input.reviewed === 0

    let next: string | null
    if (start && isUnstarted && !isApproved(overview)) {
        next = start
    } else if (catchUp && needsCatchUp) {
        next = catchUp
    } else if (approve && !isApproved(overview)) {
        next = approve.key
    } else {
        next = firstOf("land") ?? approve?.key ?? actions[0]?.key ?? null
    }

    return { actions, next }
}
