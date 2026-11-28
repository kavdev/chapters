import { useRef, useState, type MouseEvent } from "react"

import {
    countNeeds,
    groupProject,
    REVIEW_NEEDS,
    waitsOnReviewer,
    type ChapterReview,
    type MilestoneGroup,
    type Project,
    type ProjectPullRequest,
    type ProjectTicket,
    type ReviewNeed,
    type ReviewProjects,
} from "../../../shared/project"
import { Chevron } from "../../Chevron"
import { Dialog, DialogHeader, DialogTitle } from "../../Dialog"
import { ExternalLinkIcon } from "../../icons"

import styles from "./ProjectDialog.module.css"

type ProjectDialogProps = {
    reviewId: string
    /** The review's projects, or undefined until Linear has answered. */
    projects: ReviewProjects | undefined
    /** Why Linear could not be read, when it couldn't. */
    error: string | null
    onClose: () => void
}

const NEED_WORDS: Record<ReviewNeed, string> = {
    notReady: "not ready yet",
    readyForReview: "ready for review",
    inReview: "in review",
    readyToMerge: "ready to merge",
    past: "past review",
}

/** The color each kind of ticket has in a progress bar. The three review states are Linear's own colors for them. */
const NEED_COLORS: Record<ReviewNeed, string> = {
    notReady: "var(--faint)",
    readyForReview: "#e25f8d",
    inReview: "#26b5ce",
    readyToMerge: "#4cb782",
    past: "color-mix(in srgb, var(--success) 45%, var(--border))",
}

/** What a set of tickets asks of the reviewer, in a few words: "2 ready for review · 1 in review". */
/** A dot in a need's color, which ties a count to its part of the bar. */
function NeedDot(props: { need: ReviewNeed }) {
    return <span className={styles.needDot} style={{ background: NEED_COLORS[props.need] }} />
}

function describeNeeds(tickets: readonly ProjectTicket[]): string {
    const counts = countNeeds(tickets)
    const waiting = (["readyForReview", "inReview", "readyToMerge"] as const).filter((need) => counts[need] > 0)
    if (waiting.length > 0) {
        return waiting.map((need) => `${counts[need]} ${NEED_WORDS[need]}`).join(" · ")
    }

    return counts.notReady > 0 ? `${counts.notReady} ${NEED_WORDS.notReady}` : "all past review"
}

/** A bar cut into what its tickets ask of the reviewer. */
function NeedBar(props: { tickets: readonly ProjectTicket[]; className?: string }) {
    const counts = countNeeds(props.tickets)

    return (
        <span className={`${styles.bar} ${props.className ?? ""}`} aria-hidden="true">
            {REVIEW_NEEDS.filter((need) => counts[need] > 0).map((need) => (
                <span key={need} style={{ flexGrow: counts[need], background: NEED_COLORS[need] }} />
            ))}
        </span>
    )
}

/**
 * Linear's own icons, by file. They are the drawings the Linear extension for Raycast ships
 * (github.com/raycast/extensions, extensions/linear/assets/linear-icons), one file per icon, named as Linear
 * names the icon but in small letters. An icon Linear added since has no file here.
 */
const ICON_FILES = import.meta.glob<string>("./linear-icons/*.svg", {
    query: "?url&no-inline",
    import: "default",
    eager: true,
})

const iconFile = (name: string): string | undefined => ICON_FILES[`./linear-icons/${name.toLowerCase()}.svg`]

/**
 * A project's mark, as Linear shows it: its emoji, or its icon drawn in the project's color. A project with no
 * icon, or with one there is no drawing of, gets the icon Linear gives a project by default.
 */
export function ProjectMark(props: { project: Pick<Project, "icon" | "color"> }) {
    const { icon, color } = props.project
    if (icon?.kind === "emoji") {
        return <span className={styles.emoji}>{icon.emoji}</span>
    }
    if (icon?.kind === "image") {
        return <img className={styles.picture} src={icon.url} alt="" />
    }

    const file = (icon ? iconFile(icon.name) : undefined) ?? iconFile("project")

    // The drawing is a stencil: the color shows through its shape.
    return (
        <span className={styles.icon} style={{ maskImage: `url("${file}")`, background: color ?? "var(--muted)" }} />
    )
}

/** Who a ticket is assigned to: their picture, or their initials when they have none or it does not load. */
function Assignee(props: { assignee: ProjectTicket["assignee"] }) {
    const { assignee } = props
    const [hasFailed, setHasFailed] = useState(false)

    if (assignee?.avatarUrl && !hasFailed) {
        return (
            <img
                className={styles.avatar}
                src={assignee.avatarUrl}
                alt=""
                title={assignee.name}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setHasFailed(true)}
            />
        )
    }

    return (
        <span className={styles.avatar} title={assignee?.name ?? "No one is assigned"}>
            {assignee ? initialsOf(assignee.name) : ""}
        </span>
    )
}

/**
 * The Linear project a review's tickets belong to, as a reviewer follows it: milestone by milestone, with what
 * waits on a review in front and what is past it folded away.
 *
 * It is not Linear's list over again. Each ticket shows its pull request and how far the reader's review of it
 * is, and the pull request opens in Chapters, so a project's pull requests can be walked from here one by one.
 * A ticket itself opens in Linear.
 */
export function ProjectDialog(props: ProjectDialogProps) {
    const { projects } = props
    const dialog = useRef<HTMLDialogElement>(null)
    const [chosenId, setChosenId] = useState<string | null>(null)
    const [isOnlyWaiting, setIsOnlyWaiting] = useState(false)
    /** Milestones opened (true) or closed (false) by hand. The others follow `opensByItself`. */
    const [expansion, setExpansion] = useState<Record<string, boolean>>({})
    /** Milestones whose tickets past the review were asked for. */
    const [shownPast, setShownPast] = useState<ReadonlySet<string>>(new Set())

    const project = projects?.projects.find((candidate) => candidate.id === chosenId) ?? projects?.projects[0]
    const reviewTickets = new Set(projects?.reviewTickets ?? [])
    const groups = project ? groupProject(project) : []
    const keyOf = (group: MilestoneGroup): string => `${project?.id}/${group.id ?? "none"}`
    // A milestone opens by itself when something in it waits on a review, or when this review's tickets are in it.
    const opensByItself = (group: MilestoneGroup): boolean =>
        group.tickets.some((ticket) => waitsOnReviewer(ticket) || reviewTickets.has(ticket.identifier))
    const isExpanded = (group: MilestoneGroup): boolean => expansion[keyOf(group)] ?? opensByItself(group)

    return (
        <Dialog ref={dialog} className={styles.dialog} startsOn="dialog" onClose={props.onClose}>
            <DialogHeader className={styles.header}>
                {/* One project is the dialog's title. Several are chips to choose among. */}
                {projects?.projects.length === 1 && project && (
                    <DialogTitle className={styles.title}>
                        <ProjectMark project={project} />
                        {project.name}
                    </DialogTitle>
                )}
                {/* On a phone the projects go to a line of their own under the title row. */}
                <span className={styles.projects}>
                    {(projects?.projects.length ?? 0) > 1 &&
                        projects?.projects.map((candidate) => (
                            <button
                                key={candidate.id}
                                type="button"
                                className={`${styles.project} ${candidate.id === project?.id ? styles.chosen : ""}`}
                                title="Ctrl+click opens the project's issues in Linear"
                                onClick={(event) => {
                                    if (event.ctrlKey || event.metaKey) {
                                        window.open(`${candidate.url}/issues`, "_blank", "noreferrer")
                                    } else {
                                        setChosenId(candidate.id)
                                    }
                                }}
                            >
                                <ProjectMark project={candidate} />
                                {candidate.name}
                            </button>
                        ))}
                </span>
                {!project && <DialogTitle className={styles.title}>Project</DialogTitle>}
                <span className={styles.spacer} />
                {project && (
                    <a className={styles.out} href={`${project.url}/issues`} target="_blank" rel="noreferrer">
                        <span className={styles.outWords}>Open in </span>Linear <ExternalLinkIcon />
                    </a>
                )}
            </DialogHeader>

            {!project && (
                <p className={styles.message}>
                    {props.error
                        ? `Linear could not be read. ${props.error}`
                        : !projects
                          ? "Reading the project from Linear…"
                          : !projects.isConnected
                            ? "Linear is not connected. Run `chapters linear login`."
                            : "None of this review's tickets is in a Linear project."}
                </p>
            )}

            {project && projects && (
                <>
                    <div className={styles.summary}>
                        <span>
                            <strong>{project.tickets.length}</strong> tickets
                        </span>
                        <NeedBar tickets={project.tickets} className={styles.wide} />
                        {REVIEW_NEEDS.filter((need) => countNeeds(project.tickets)[need] > 0).map((need) => (
                            <span key={need} className={styles.needCount}>
                                <NeedDot need={need} />
                                <strong>{countNeeds(project.tickets)[need]}</strong> {NEED_WORDS[need]}
                            </span>
                        ))}
                        <button
                            type="button"
                            className={`${styles.toggle} ${isOnlyWaiting ? styles.on : ""}`}
                            aria-pressed={isOnlyWaiting}
                            onClick={() => setIsOnlyWaiting(!isOnlyWaiting)}
                        >
                            Only what waits on me
                        </button>
                    </div>

                    <div className={styles.milestones}>
                        {isOnlyWaiting && !project.tickets.some(waitsOnReviewer) && (
                            <p className={styles.message}>Nothing in this project waits on a review right now.</p>
                        )}
                        {groups
                            .filter((group) => !isOnlyWaiting || group.tickets.some(waitsOnReviewer))
                            .map((group) => (
                                <section key={keyOf(group)}>
                                    <button
                                        type="button"
                                        className={styles.milestone}
                                        aria-expanded={isOnlyWaiting || isExpanded(group)}
                                        onClick={() =>
                                            setExpansion((current) => ({
                                                ...current,
                                                [keyOf(group)]: !isExpanded(group),
                                            }))
                                        }
                                    >
                                        <span className={styles.chevron}>
                                            <Chevron isOpen={isOnlyWaiting || isExpanded(group)} inheritsColor />
                                        </span>
                                        <span className={styles.diamond}>◆</span>
                                        {group.name}
                                        <span className={styles.count}>{group.tickets.length}</span>
                                        <span className={styles.milestoneEnd}>
                                            <NeedBar tickets={group.tickets} />
                                            {describeNeeds(group.tickets)}
                                        </span>
                                    </button>

                                    {(isOnlyWaiting || isExpanded(group)) && (
                                        <MilestoneTickets
                                            group={group}
                                            isOnlyWaiting={isOnlyWaiting}
                                            isPastShown={shownPast.has(keyOf(group))}
                                            onShowPast={() =>
                                                setShownPast((current) => new Set(current).add(keyOf(group)))
                                            }
                                            reviewId={props.reviewId}
                                            reviewTickets={reviewTickets}
                                            repository={projects.repository}
                                            chapterReviews={projects.chapterReviews}
                                        />
                                    )}
                                </section>
                            ))}
                    </div>

                    <footer className={styles.footer}>
                        A ticket opens in Linear. Its pull request opens in Chapters (Ctrl+click: GitHub).
                    </footer>
                </>
            )}
        </Dialog>
    )
}

type TicketContext = {
    reviewId: string
    reviewTickets: ReadonlySet<string>
    repository: string | null
    chapterReviews: Record<string, ChapterReview>
}

/**
 * A milestone's tickets under their statuses. The statuses past the review are folded into one line until they
 * are asked for, unless one of them holds a ticket of this review.
 */
function MilestoneTickets(
    props: TicketContext & {
        group: MilestoneGroup
        isOnlyWaiting: boolean
        isPastShown: boolean
        onShowPast: () => void
    },
) {
    const { group } = props
    const holdsReviewTicket = (tickets: readonly ProjectTicket[]): boolean =>
        tickets.some((ticket) => props.reviewTickets.has(ticket.identifier))
    const isFolded = (status: MilestoneGroup["statuses"][number]): boolean =>
        status.need === "past" && !props.isPastShown && !holdsReviewTicket(status.tickets)

    const shown = group.statuses.filter(
        (status) => (!props.isOnlyWaiting || status.tickets.some(waitsOnReviewer)) && !isFolded(status),
    )
    const folded = props.isOnlyWaiting ? [] : group.statuses.filter(isFolded)
    const foldedCount = folded.reduce((sum, status) => sum + status.tickets.length, 0)

    return (
        <>
            {shown.map((status) => (
                <div key={status.stateName}>
                    <h3 className={styles.status}>
                        <span className={styles.dot} style={{ background: status.stateColor }} />
                        {status.stateName} · {status.tickets.length}
                    </h3>
                    {status.tickets.map((ticket) => (
                        <TicketRow key={ticket.identifier} ticket={ticket} {...props} />
                    ))}
                </div>
            ))}
            {foldedCount > 0 && (
                <button type="button" className={styles.folded} onClick={props.onShowPast}>
                    {foldedCount} {foldedCount === 1 ? "ticket" : "tickets"} past your review, folded. Show them
                </button>
            )}
        </>
    )
}

const PULL_REQUEST_DOTS: Record<ProjectPullRequest["state"], string | undefined> = {
    open: styles.isOpen,
    draft: styles.isDraft,
    merged: styles.isMerged,
    closed: styles.isClosed,
}

const PULL_REQUEST_WORDS: Record<ProjectPullRequest["state"], string> = {
    open: "open",
    draft: "draft",
    merged: "merged",
    closed: "closed",
}

function initialsOf(name: string): string {
    return name
        .split(/[\s._-]+/)
        .map((part) => part.charAt(0))
        .join("")
        .slice(0, 2)
        .toUpperCase()
}

function TicketRow(props: TicketContext & { ticket: ProjectTicket }) {
    const { ticket } = props
    const isOfThisReview = props.reviewTickets.has(ticket.identifier)
    // The pull requests worth showing: those still open, or else the one that was merged.
    const live = ticket.pullRequests.filter(
        (pullRequest) => pullRequest.state === "open" || pullRequest.state === "draft",
    )
    const shown = live.length > 0 ? live.slice(0, 2) : ticket.pullRequests.slice(0, 1)

    return (
        <div className={`${styles.row} ${isOfThisReview ? styles.mine : ""}`}>
            <a className={styles.ticket} href={ticket.url} target="_blank" rel="noreferrer" title={ticket.title}>
                <span className={styles.id}>{ticket.identifier}</span>
                <span className={styles.name}>{ticket.title}</span>
                {isOfThisReview && <span className={styles.here}>this review</span>}
            </a>
            <span className={styles.pullRequests}>
                {shown.map((pullRequest) => (
                    <PullRequestChip key={pullRequest.url} pullRequest={pullRequest} {...props} />
                ))}
                {ticket.pullRequests.length > shown.length && (
                    <span className={styles.others} title="Earlier pull requests of this ticket">
                        +{ticket.pullRequests.length - shown.length}
                    </span>
                )}
            </span>
            <Assignee assignee={ticket.assignee} />
        </div>
    )
}

/**
 * A ticket's pull request. One of the review's own repository opens in Chapters: its review when it has one, and
 * otherwise a link that opens one. With Ctrl or Cmd it goes to GitHub, as does one of another repository always.
 */
function PullRequestChip(props: TicketContext & { pullRequest: ProjectPullRequest }) {
    const { pullRequest } = props
    const isOfThisRepository = props.repository !== null && pullRequest.repository === props.repository
    const review = isOfThisRepository ? props.chapterReviews[String(pullRequest.number)] : undefined
    const isLive = pullRequest.state === "open" || pullRequest.state === "draft"

    const inChapters = review
        ? `#review=${review.reviewId}`
        : `#open=${pullRequest.number}&from=${encodeURIComponent(props.reviewId)}`
    // A review with no files is one whose commits can't be told from its base any more. It has nothing to say.
    const progress =
        review && review.total > 0
            ? `${review.reviewed} of ${review.total} files reviewed`
            : isLive && isOfThisRepository
              ? "not opened"
              : null

    function goToGitHub(event: MouseEvent<HTMLAnchorElement>): void {
        if (isOfThisRepository && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            window.open(pullRequest.url, "_blank", "noreferrer")
        }
    }

    return (
        <a
            className={styles.pullRequest}
            href={isOfThisRepository ? inChapters : pullRequest.url}
            target="_blank"
            rel="noreferrer"
            title={isOfThisRepository ? "Open in Chapters. Ctrl+click opens it on GitHub." : "Open on GitHub"}
            onClick={goToGitHub}
        >
            <span className={`${styles.dot} ${PULL_REQUEST_DOTS[pullRequest.state]}`} />#{pullRequest.number}
            <span className={styles.state}>
                {[PULL_REQUEST_WORDS[pullRequest.state], progress].filter((part) => part !== null).join(" · ")}
            </span>
        </a>
    )
}
