import type { Project, ReviewProjects } from "../shared/project"
import type { WorkflowState } from "../shared/ticket"

import { readChapterReviews } from "./chapterReviews"
import type { Database } from "./database"
import { keep, type Kept } from "./keep"
import { readLinearKey } from "./linear/api"
import { fetchProject, fetchProjectIdsOfTickets, readTeamStates } from "./linear/projects"
import type { MarkService } from "./marks"
import type { ReviewService } from "./reviews"
import type { TicketService } from "./tickets"

/** How long a project read from Linear is reused. The page asks again whenever its dialog opens. */
const PROJECT_FRESH_MILLISECONDS = 60_000

/** How long what rarely changes is reused: a team's workflow states, and which project a ticket is in. */
const SLOW_FRESH_MILLISECONDS = 10 * 60_000

export type ProjectService = ReturnType<typeof createProjectService>

/**
 * The Linear projects a review's tickets belong to, each with all of its tickets, for the reader who follows a
 * project milestone by milestone. A ticket comes with its pull requests, and a pull request with how far the
 * reader's review of it is, when it has one here.
 */
export function createProjectService(
    database: Database,
    reviews: ReviewService,
    tickets: TicketService,
    marks: MarkService,
) {
    const projects = new Map<string, Kept<Project | null>>()
    const projectsOfTickets = new Map<string, Kept<string[]>>()
    const teamStates = new Map<string, Kept<Map<string, WorkflowState[]>>>()

    return {
        async forReview(reviewId: string): Promise<ReviewProjects> {
            const key = await readLinearKey()
            const nothing = { projects: [], reviewTickets: [], repository: null, chapterReviews: {} }
            if (!key) {
                return { isConnected: false, ...nothing }
            }

            const reviewTickets = (await tickets.list(reviewId)).tickets.map((ticket) => ticket.identifier)
            if (reviewTickets.length === 0) {
                return { isConnected: true, ...nothing }
            }

            // Asked for all of the review's tickets at once, and kept under the tickets it was asked for.
            const distinctIds = await keep(projectsOfTickets, reviewTickets.join(" "), SLOW_FRESH_MILLISECONDS, () =>
                fetchProjectIdsOfTickets(key, reviewTickets),
            )
            const states = await keep(teamStates, "teams", SLOW_FRESH_MILLISECONDS, () => readTeamStates(key))

            const [found, repository, repositoryKey] = await Promise.all([
                Promise.all(
                    distinctIds.map((id) =>
                        keep(projects, id, PROJECT_FRESH_MILLISECONDS, () => fetchProject(key, id, states)),
                    ),
                ),
                reviews.githubRepository(reviewId),
                reviews.repositoryKey(reviewId),
            ])

            const shown = found.filter((project) => project !== null)
            // Only the pull requests the projects' tickets name are looked at. Every review of the repository,
            // as it was, had the commits of each one read whenever a page asked for a project.
            const numbers = shown.flatMap((project) =>
                project.tickets.flatMap((ticket) =>
                    ticket.pullRequests
                        .filter((pullRequest) => pullRequest.repository === repository)
                        .map((pullRequest) => pullRequest.number),
                ),
            )

            return {
                isConnected: true,
                projects: shown,
                reviewTickets,
                repository,
                chapterReviews: await readChapterReviews(database, reviews, marks, repositoryKey, [
                    ...new Set(numbers),
                ]),
            }
        },

        /** Forgets what was read, so the next reading shows a ticket that was just moved. */
        forget(): void {
            projects.clear()
        },
    }
}
