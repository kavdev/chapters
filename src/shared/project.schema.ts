/**
 * The schemas of Linear projects, and the types inferred from them. The page takes the types from `./project` and
 * never imports this file, which keeps zod out of what it loads.
 */
import { z } from "zod"

import { ticketStageSchema } from "./ticket.schema"

/** A pull request tied to a ticket, as Linear knows it. */
const projectPullRequestSchema = z.object({
    number: z.number(),
    url: z.string(),
    /** `owner/name`. */
    repository: z.string(),
    state: z.enum(["open", "draft", "merged", "closed"]),
})
export type ProjectPullRequest = z.infer<typeof projectPullRequestSchema>

const projectTicketSchema = z.object({
    identifier: z.string(),
    title: z.string(),
    url: z.string(),
    stateName: z.string(),
    stateColor: z.string(),
    /** Where the state stands in the team's workflow: the kind of state first, then its place among that kind. */
    stateRank: z.tuple([z.number(), z.number()]),
    stage: ticketStageSchema,
    /** The milestone's id, or null for a ticket in none. */
    milestoneId: z.string().nullable(),
    assignee: z.object({ name: z.string(), avatarUrl: z.string().nullable() }).nullable(),
    pullRequests: z.array(projectPullRequestSchema),
})
export type ProjectTicket = z.infer<typeof projectTicketSchema>

/**
 * A project's icon. Linear lets a project have one of three kinds:
 *
 * - `emoji`: an ordinary emoji.
 * - `named`: one of Linear's own drawn icons, by the name Linear gives it ("Joystick"). The page holds the
 *   drawings, and draws the one of that name in the project's color.
 * - `image`: an emoji the workspace uploaded, as a `data:` address of the picture.
 */
const projectIconSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("emoji"), emoji: z.string() }),
    z.object({ kind: z.literal("named"), name: z.string() }),
    z.object({ kind: z.literal("image"), url: z.string() }),
])
export type ProjectIcon = z.infer<typeof projectIconSchema>

const projectSchema = z.object({
    id: z.string(),
    name: z.string(),
    url: z.string(),
    color: z.string().nullable(),
    /** Null for a project with no icon, or with one that could not be read. */
    icon: projectIconSchema.nullable(),
    milestones: z.array(z.object({ id: z.string(), name: z.string(), sortOrder: z.number() })),
    tickets: z.array(projectTicketSchema),
})
export type Project = z.infer<typeof projectSchema>

/** How far the reader's review of a pull request is, for one that has a review in Chapters. */
export const chapterReviewSchema = z.object({ reviewId: z.string(), reviewed: z.number(), total: z.number() })
export type ChapterReview = z.infer<typeof chapterReviewSchema>

const reviewProjectsSchema = z.object({
    /** False when Linear is not connected. */
    isConnected: z.boolean(),
    /** The Linear projects the review's tickets belong to, usually one. */
    projects: z.array(projectSchema),
    /** The ids of the review's own tickets, to mark them in the project. */
    reviewTickets: z.array(z.string()),
    /** `owner/name` of the review's repository on GitHub. Only its pull requests can be opened in Chapters. */
    repository: z.string().nullable(),
    /** The Chapters reviews of the repository's pull requests, by pull request number. */
    chapterReviews: z.record(z.string(), chapterReviewSchema),
})
export type ReviewProjects = z.infer<typeof reviewProjectsSchema>
