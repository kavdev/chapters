import type { Project, ProjectTicket } from "./project.schema"
import { REVIEW_STATE_NAMES, type TicketStage } from "./ticket"

// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
export type {
    ChapterReview,
    Project,
    ProjectIcon,
    ProjectPullRequest,
    ProjectTicket,
    ReviewProjects,
} from "./project.schema"

/**
 * What a ticket asks of a reviewer:
 *
 * - `notReady`: work that has not been handed over for review.
 * - `readyForReview`, `inReview`, `readyToMerge`: the three states a review moves a ticket through.
 * - `past`: everything after, and tickets that were cancelled.
 */
export type ReviewNeed = "notReady" | "readyForReview" | "inReview" | "readyToMerge" | "past"

export const REVIEW_NEEDS: readonly ReviewNeed[] = ["notReady", "readyForReview", "inReview", "readyToMerge", "past"]

/** The state right before "In Review": the author's hand-over. */
const READY_FOR_REVIEW_STATE = "Ready for Review"

export function reviewNeedOf(ticket: { stage: TicketStage; stateName: string }): ReviewNeed {
    if (ticket.stage === "inReview") {
        return "inReview"
    }
    if (ticket.stateName === REVIEW_STATE_NAMES.readyToMerge) {
        return "readyToMerge"
    }
    if (ticket.stage === "beforeReview" || ticket.stage === "unknown") {
        return ticket.stateName === READY_FOR_REVIEW_STATE ? "readyForReview" : "notReady"
    }

    return "past"
}

/** Whether a ticket is one the reviewer has something to do with now. */
export function waitsOnReviewer(ticket: { stage: TicketStage; stateName: string }): boolean {
    const need = reviewNeedOf(ticket)

    return need === "readyForReview" || need === "inReview" || need === "readyToMerge"
}

/** One status of a milestone with its tickets. */
type StatusGroup = { stateName: string; stateColor: string; need: ReviewNeed; tickets: ProjectTicket[] }

/** One milestone of a project with its tickets by status. */
export type MilestoneGroup = { id: string | null; name: string; tickets: ProjectTicket[]; statuses: StatusGroup[] }

/** Statuses the reviewer acts on come first, then work not handed over yet, then everything past the review. */
const NEED_ORDER: readonly ReviewNeed[] = ["readyForReview", "inReview", "readyToMerge", "notReady", "past"]

/**
 * A project's tickets by milestone, then by status. Milestones are in the project's own order, with the tickets
 * that have none at the end. Within a milestone the statuses a reviewer acts on come first, and statuses of one
 * kind are in the order of the team's workflow.
 */
export function groupProject(project: Project): MilestoneGroup[] {
    const milestones = [...project.milestones].sort((left, right) => left.sortOrder - right.sortOrder)
    const places: { id: string | null; name: string }[] = [...milestones, { id: null, name: "No milestone" }]

    return places.flatMap((place) => {
        const tickets = project.tickets.filter((ticket) =>
            place.id === null
                ? !milestones.some((milestone) => milestone.id === ticket.milestoneId)
                : ticket.milestoneId === place.id,
        )
        if (tickets.length === 0) {
            return []
        }

        const statuses = new Map<string, StatusGroup>()
        for (const ticket of tickets) {
            const known = statuses.get(ticket.stateName)
            if (known) {
                known.tickets.push(ticket)
            } else {
                statuses.set(ticket.stateName, {
                    stateName: ticket.stateName,
                    stateColor: ticket.stateColor,
                    need: reviewNeedOf(ticket),
                    tickets: [ticket],
                })
            }
        }

        const rankOf = (group: StatusGroup): [number, number, number] => {
            const [kind = 0, position = 0] = group.tickets[0]?.stateRank ?? []

            return [NEED_ORDER.indexOf(group.need), kind, position]
        }
        const ordered = [...statuses.values()].sort((left, right) => {
            const [leftRank, rightRank] = [rankOf(left), rankOf(right)]

            return leftRank[0] - rightRank[0] || leftRank[1] - rightRank[1] || leftRank[2] - rightRank[2]
        })

        return [{ id: place.id, name: place.name, tickets, statuses: ordered }]
    })
}

/** How many of some tickets ask each thing of a reviewer. */
export function countNeeds(tickets: readonly ProjectTicket[]): Record<ReviewNeed, number> {
    const counts: Record<ReviewNeed, number> = {
        notReady: 0,
        readyForReview: 0,
        inReview: 0,
        readyToMerge: 0,
        past: 0,
    }
    for (const ticket of tickets) {
        counts[reviewNeedOf(ticket)] += 1
    }

    return counts
}
