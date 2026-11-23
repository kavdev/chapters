import { countNeeds, groupProject, REVIEW_NEEDS, type ReviewProjects } from "../../../shared/project"
import { ProjectMark } from "../project/ProjectDialog"

import { CheckStateIcon } from "./CheckStateIcon"
import styles from "./PullRequestPage.module.css"
import { ReadinessRow } from "./ReadinessRow"

const NEED_WORDS = {
    notReady: "not ready yet",
    readyForReview: "ready for review",
    inReview: "in review",
    readyToMerge: "ready to merge",
    past: "past review",
} as const

/**
 * The Linear project the pull request's tickets are in, with the milestone they belong to and where that
 * milestone's tickets stand. The whole line opens the project's view.
 */
export function ProjectRow(props: { projects: ReviewProjects; onShowProject: () => void }) {
    const reviewTickets = new Set(props.projects.reviewTickets)

    return (
        <ReadinessRow label="Project" icon={<CheckStateIcon state="skipped" label="Project" />}>
            <ul className={styles.projects}>
                {props.projects.projects.map((project) => {
                    // The milestones this pull request's tickets are in say more than the whole project does.
                    const milestones = groupProject(project).filter((group) =>
                        group.tickets.some((ticket) => reviewTickets.has(ticket.identifier)),
                    )
                    const tickets = milestones.flatMap((group) => group.tickets)
                    const counts = countNeeds(tickets)

                    return (
                        <li key={project.id}>
                            <button type="button" className={styles.project} onClick={props.onShowProject}>
                                <ProjectMark project={project} />
                                <span className={styles.projectName}>{project.name}</span>
                                <span className={styles.projectMilestone}>
                                    {milestones.map((group) => group.name).join(", ")}
                                </span>
                                <span className={styles.projectCounts}>
                                    {REVIEW_NEEDS.filter((need) => counts[need] > 0)
                                        .map((need) => `${counts[need]} ${NEED_WORDS[need]}`)
                                        .join(" · ")}
                                </span>
                                <kbd>L</kbd>
                            </button>
                        </li>
                    )
                })}
            </ul>
        </ReadinessRow>
    )
}
