/**
 * The schemas of Linear tickets, and the types inferred from them. The page takes the types from `./ticket` and never
 * imports this file, which keeps zod out of what it loads.
 */
import { z } from "zod"

export const ticketMoveSchema = z.enum(["inReview", "readyToMerge"])
export type TicketMove = z.infer<typeof ticketMoveSchema>

/**
 * Where a ticket is, seen from the review:
 *
 * - `beforeReview`: any state ahead of "In Review" in the team's workflow, such as "Ready for Review".
 * - `inReview`: the "In Review" state itself.
 * - `afterReview`: "Ready to Merge" and everything after it.
 * - `closed`: cancelled or a duplicate.
 * - `unknown`: the team has no "In Review" state, so there is nothing to compare with.
 */
export const ticketStageSchema = z.enum(["beforeReview", "inReview", "afterReview", "closed", "unknown"])
export type TicketStage = z.infer<typeof ticketStageSchema>

const ticketSchema = z.object({
    identifier: z.string(),
    title: z.string(),
    url: z.string(),
    stateName: z.string(),
    /** The state's color in Linear, as a hex color. */
    stateColor: z.string(),
    stage: ticketStageSchema,
})
export type Ticket = z.infer<typeof ticketSchema>

/** A ticket of a review, with how the review is tied to it. */
const reviewTicketSchema = ticketSchema.extend({
    /**
     * The strongest tie between the ticket and the review's pull request or commits, in the words that made it:
     * "Closes", "Part of", or where the id was named when no such word was used. A ticket that only Linear ties
     * to the pull request says so: "Closes, per Linear".
     */
    relation: z.string(),
})
export type ReviewTicket = z.infer<typeof reviewTicketSchema>

const reviewTicketsSchema = z.object({
    /** False when Linear is not connected. No ticket is shown then. */
    isConnected: z.boolean(),
    /** Every ticket the review's commits or its pull request are tied to, that Linear knows. */
    tickets: z.array(reviewTicketSchema),
})
export type ReviewTickets = z.infer<typeof reviewTicketsSchema>
