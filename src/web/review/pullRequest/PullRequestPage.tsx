import { useMutation, useQuery } from "@tanstack/react-query"
import { useEffect, useState, type ReactNode } from "react"

import { actionsForRepository } from "../../../shared/action"
import { approvalBlockers, type ConversationEntry, type PullRequestOverview } from "../../../shared/pullRequest"
import type { ReviewProjects } from "../../../shared/project"
import type { Settings, SettingsPatch } from "../../../shared/review"
import type { Progress } from "../../../shared/reviewState"
import { placeIn, type Dependency, type PullRequestStack } from "../../../shared/stack"
import type { ReviewThread } from "../../../shared/reviewThread"
import { canMove, REVIEW_STATE_NAMES, type ReviewTicket } from "../../../shared/ticket"
import { client, queryClient, trpc } from "../../api"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { Skeleton, Spinner } from "../../Skeleton"
import { ExternalLinkIcon, SidebarIcon } from "../../icons"
import { useShortcuts } from "../../useShortcuts"
import paneStyles from "../ChangePane.module.css"
import { StateIcon } from "../StateIcon"

// The dialog comes before the sections so that its stylesheet loads before the overview's.
import { ApproveDialog } from "./ApproveDialog"
import { Actions } from "./Actions"
import { Conversation } from "./Conversation"
import { LabelList, LabelRefusals } from "./Labels"
import { actionsOf, approvalStateOf } from "./pullRequestActions"
import styles from "./PullRequestPage.module.css"
import { StandingChip } from "./PullRequestStatus"
import { Readiness } from "./Readiness"
import { ReadinessRow } from "./ReadinessRow"
import { NextInStack } from "./StackRows"
import { useLabelEdits, type LabelEdits } from "./useLabelEdits"
import { WorkflowRuns } from "./WorkflowRuns"

/** How old the repository's labels can be when the picker opens before they are read from GitHub again. */
const LABELS_FRESH_ON_OPEN_MILLISECONDS = 60_000

type PullRequestPageProps = {
    reviewId: string
    /** The pull request as GitHub has it, or undefined until it has been read. */
    overview: PullRequestOverview | undefined
    /** Why GitHub could not be read, when it couldn't. What was read before stays on screen. */
    error: string | null
    /** True while `overview` is the last reading and GitHub is being asked again. Nothing can be acted on then. */
    isStale: boolean
    /** The review's title, which is on hand before GitHub has answered: "#6867 Added sorting to the search…". */
    title: string
    /** How much of the review's files are marked as reviewed. */
    progress: Progress
    /** The Linear tickets the pull request and its commits are tied to. */
    tickets: readonly ReviewTicket[]
    /** The GitHub stack the pull request is part of. Null when it is in none, or GitHub has not said yet. */
    stack: PullRequestStack | null
    /** False until GitHub has said whether there is a stack. What comes next depends on it. */
    isStackKnown: boolean
    /** The pull requests this one waits on with no GitHub stack: its base branch's, and those its body names. */
    dependencies: readonly Dependency[]
    /** The pull request's review threads on GitHub, each with the chapter it belongs in. */
    threads: readonly ReviewThread[]
    /** Each chapter's number, by what its commit changes. */
    chapterNumbers: ReadonlyMap<string, number>
    /** Leaves the overview for a thread in its chapter. */
    onShowThread: (thread: ReviewThread) => void
    /** The number of the chapter a comment in the conversation is on, when it says which commit it is on. */
    chapterOfComment: (entry: ConversationEntry) => number | null
    /** Leaves the overview for such a comment in its chapter. */
    onShowComment: (entry: ConversationEntry) => void
    /** Shows every chapter's files in the rail, or hides them all when they are all shown. */
    onToggleAllRailFiles: () => void
    /** Opens the dialog that writes guides for the review's commits. */
    onAskForGuides: () => void
    /** Opens the dialog that takes the screens of the review's commits. */
    onAskForScreens: () => void
    /** Opens the dialog that sends notes to an agent. */
    onSendNotes: () => void
    /** Leaves the overview for the review's first note, to go through the notes one by one. */
    onGoThroughNotes: () => void
    /** The Linear projects the review's tickets are in, once Linear has answered. */
    projects: ReviewProjects | undefined
    /** Opens the view of the tickets' Linear project. Missing when the review's tickets are in no project. */
    onShowProject: (() => void) | undefined
    settings: Settings
    /** The number of the commit that closing the overview returns to. */
    commitNumber: number
    onClose: () => void
    onGoToChapter: (number: number) => void
    onChangeSettings: (changes: SettingsPatch) => void
    /** The bar that says the review shows Claude's changes, while there are any. */
    changesBar: ReactNode
}

/**
 * The pull request overview, shown in place of a commit: the title with what can be done beside it, where the
 * pull request stands, then its description and the conversation under it.
 *
 * `O` or Escape returns to the commit that was open, `A` asks to approve, and `Shift+L` opens the labels.
 */
export function PullRequestPage(props: PullRequestPageProps) {
    const { reviewId, overview, progress, settings } = props
    const [isApproveOpen, setIsApproveOpen] = useState(false)
    const [isCheckListOpen, setIsCheckListOpen] = useState(false)
    const [isActionMenuOpen, setIsActionMenuOpen] = useState(false)
    const [isLabelPickerOpen, setIsLabelPickerOpen] = useState(false)
    // The repository's labels, for the picker and for the workflows they start at the foot of the list of checks.
    // They are read once one of those is wanted, when its button is pointed at or opened, and not with every
    // overview: most readings of a pull request open neither. A pull request with no checks reads them at once,
    // to know whether its list has anything to open. The server keeps them for ten minutes, and nothing asks for
    // them on a timer.
    const [areLabelsWanted, setAreLabelsWanted] = useState(false)
    const wantLabels = () => setAreLabelsWanted(true)
    const labelsQuery = useQuery(
        trpc.pullRequest.labels.queryOptions(
            { reviewId },
            {
                enabled: areLabelsWanted || isLabelPickerOpen || isCheckListOpen || overview?.checks.length === 0,
                staleTime: 10 * 60_000,
            },
        ),
    )
    const labelEdits = useLabelEdits(reviewId, overview?.labels, labelsQuery.data)
    // Opening the picker asks for the labels again, so one made or renamed on GitHub is in it. The server reads
    // them anew when its reading is more than a minute old, and the picker shows what it had until they come.
    useEffect(() => {
        if (!isLabelPickerOpen) {
            return
        }

        client.pullRequest.labels
            .query({ reviewId, maxAge: LABELS_FRESH_ON_OPEN_MILLISECONDS })
            .then((labels) => queryClient.setQueryData(trpc.pullRequest.labels.queryKey({ reviewId }), labels))
            // The labels it had stay. The next opening asks again.
            .catch(() => undefined)
    }, [isLabelPickerOpen, reviewId])

    /**
     * Approves the pull request, then moves the tickets picked in the dialog to "Ready to Merge". A ticket that
     * could not be moved does not undo the approval: it is reported, and can be moved from its own button.
     */
    const approve = useMutation({
        mutationFn: async (ticketIdentifiers: string[]) => {
            await client.pullRequest.approve.mutate({ reviewId })

            const failures: string[] = []
            for (const identifier of ticketIdentifiers) {
                await client.tickets.move.mutate({ identifier, move: "readyToMerge" }).catch((error: unknown) => {
                    failures.push(`${identifier}: ${error instanceof Error ? error.message : String(error)}`)
                })
            }

            return failures
        },
        onSuccess: () => {
            setIsApproveOpen(false)
            void queryClient.invalidateQueries(trpc.pullRequest.overview.queryFilter({ reviewId }))
            void queryClient.invalidateQueries(trpc.tickets.pathFilter())
        },
    })
    const unmovedTickets = approve.data ?? []
    const approval = overview ? approvalStateOf(overview, approve.isSuccess, props.isStale) : null
    const blockers = overview ? approvalBlockers(overview, progress.reviewed, progress.total) : []
    const place = overview && props.stack ? placeIn(props.stack, overview.number) : null
    // The actions registered with `chapters action add`. If they can't be read, the menu goes on without them.
    const registeredQuery = useQuery(trpc.actions.list.queryOptions())
    const registered = registeredQuery.data ?? (registeredQuery.isError ? [] : null)
    const actions =
        overview && approval && registered
            ? actionsOf({
                  overview,
                  approval,
                  registered: actionsForRepository(registered, overview.repository),
                  reviewed: progress.reviewed,
                  total: progress.total,
                  place,
                  dependencies: props.dependencies,
                  isStale: props.isStale,
              })
            : null

    // The keys 1 to 9 open those chapters, as they do while a commit is on screen.
    const chapterKeys = Object.fromEntries(
        Array.from({ length: 9 }, (_unused, index) => [String(index + 1), () => props.onGoToChapter(index + 1)]),
    )

    useShortcuts({
        o: props.onClose,
        // The rail's own buttons show these keys, so they work here as they do beside a commit.
        C: props.onToggleAllRailFiles,
        g: props.onAskForGuides,
        S: props.onAskForScreens,
        t: props.onSendNotes,
        T: props.onGoThroughNotes,
        l: () => props.onShowProject?.(),
        // Escape closes the innermost thing that is open: the list of checks first, then the overview. The menu
        // of actions closes itself on it, since these keys rest while a menu is open.
        Escape: () => {
            if (isCheckListOpen) {
                setIsCheckListOpen(false)
            } else {
                props.onClose()
            }
        },
        a: () => overview?.canApprove && approval?.reason === null && setIsApproveOpen(true),
        L: () => overview && setIsLabelPickerOpen(true),
        "[": () => props.onChangeSettings({ showRail: !settings.showRail }),
        ...chapterKeys,
    })

    return (
        <main className={paneStyles.pane}>
            <div className={paneStyles.toolbar}>
                <button
                    type="button"
                    className={paneStyles.iconButton}
                    aria-pressed={settings.showRail}
                    aria-label={settings.showRail ? "Hide the chapter list" : "Show the chapter list"}
                    title={`${settings.showRail ? "Hide" : "Show"} the chapter list ([)`}
                    onClick={() => props.onChangeSettings({ showRail: !settings.showRail })}
                >
                    <SidebarIcon />
                </button>
                <span className={`${paneStyles.position} ${styles.toolbarTitle}`}>
                    Pull request{overview ? ` #${overview.number}` : ""}
                </span>
                {props.isStale && !props.error && (
                    <span className={styles.refreshing}>
                        <Spinner /> Checking GitHub…
                    </span>
                )}
                <span className={paneStyles.spacer} />
                {overview?.linearReviewUrl && (
                    <a className={styles.toolbarLink} href={overview.linearReviewUrl} target="_blank" rel="noreferrer">
                        <span className={styles.toolbarLinkWords}>Open in </span>Linear <ExternalLinkIcon />
                    </a>
                )}
                {overview && (
                    <a className={styles.toolbarLink} href={overview.url} target="_blank" rel="noreferrer">
                        <span className={styles.toolbarLinkWords}>Open on </span>GitHub <ExternalLinkIcon />
                    </a>
                )}
                <button type="button" className={paneStyles.toolbarButton} onClick={props.onClose}>
                    Back to commit {props.commitNumber} <kbd>O</kbd>
                </button>
            </div>

            {props.changesBar}
            {props.error && (
                <div className={`${paneStyles.notice} ${paneStyles.noticeError}`} role="alert">
                    GitHub could not be read{overview ? ", so this may be out of date" : ""}. {props.error}
                </div>
            )}

            {unmovedTickets.length > 0 && (
                <div className={`${paneStyles.notice} ${paneStyles.noticeError}`} role="alert">
                    Approved, but not every ticket could be moved to {REVIEW_STATE_NAMES.readyToMerge}.{" "}
                    {unmovedTickets.join(" ")}
                </div>
            )}

            <div className={paneStyles.scroller}>
                {!overview && !props.error && <LoadingOverview title={props.title} progress={progress} />}
                {overview && (
                    <article className={styles.overview}>
                        <header className={styles.heading}>
                            <Heading
                                overview={overview}
                                labels={
                                    <LabelList
                                        edits={labelEdits}
                                        repositoryLabels={labelsQuery.data}
                                        labelsError={labelsQuery.error?.message ?? null}
                                        isPickerOpen={isLabelPickerOpen}
                                        onSetPickerOpen={setIsLabelPickerOpen}
                                        onWantPicker={wantLabels}
                                    />
                                }
                                labelEdits={labelEdits}
                            />
                            {overview.state === "open" && actions && props.isStackKnown && (
                                <Actions
                                    actions={actions}
                                    isReadyToApprove={blockers.length === 0}
                                    isMenuOpen={isActionMenuOpen}
                                    onSetMenuOpen={setIsActionMenuOpen}
                                    onAskToApprove={() => setIsApproveOpen(true)}
                                />
                            )}
                            {/* What comes next depends on the stack and the registered actions, so the button waits for them. */}
                            {overview.state === "open" && (!props.isStackKnown || !actions) && (
                                <div className={styles.actions}>
                                    <Skeleton width={132} height={31} />
                                </div>
                            )}
                            {overview.state === "merged" && place?.next && (
                                <NextInStack pullRequest={place.next} reviewId={reviewId} />
                            )}
                        </header>

                        <section className={styles.readiness} aria-label="Where it stands">
                            <Readiness
                                overview={overview}
                                progress={progress}
                                tickets={props.tickets}
                                projects={props.projects}
                                onShowProject={props.onShowProject}
                                stack={props.stack}
                                dependencies={props.dependencies}
                                threads={props.threads}
                                chapterNumbers={props.chapterNumbers}
                                onShowThread={props.onShowThread}
                                reviewId={reviewId}
                                isCheckListOpen={isCheckListOpen}
                                onSetCheckListOpen={setIsCheckListOpen}
                                workflowRuns={
                                    <WorkflowRuns
                                        checks={overview.checks}
                                        labels={labelsQuery.data}
                                        error={labelsQuery.error?.message ?? null}
                                        edits={labelEdits}
                                    />
                                }
                                hasWorkflowRuns={labelsQuery.data?.some((label) => label.workflows !== null) ?? false}
                                onWantWorkflowRuns={wantLabels}
                            />
                        </section>

                        <section>
                            <h3 className={styles.sectionTitle}>Description</h3>
                            {overview.body.trim() ? (
                                <GitHubMarkdown text={overview.body} />
                            ) : (
                                <p className={styles.none}>No description.</p>
                            )}
                        </section>

                        <Conversation
                            entries={overview.conversation}
                            chapterOfComment={props.chapterOfComment}
                            onShowComment={props.onShowComment}
                        />
                    </article>
                )}
            </div>

            {isApproveOpen && overview && (
                <ApproveDialog
                    overview={overview}
                    blockers={blockers}
                    tickets={props.tickets.filter((ticket) => canMove(ticket, "readyToMerge"))}
                    isPending={approve.isPending}
                    error={approve.error?.message ?? null}
                    onApprove={(ticketIdentifiers) => approve.mutate(ticketIdentifiers)}
                    onClose={() => {
                        setIsApproveOpen(false)
                        approve.reset()
                    }}
                />
            )}
        </main>
    )
}

/**
 * The overview before GitHub has answered for the first time. What Chapters has without GitHub is shown at once:
 * the title, the number, and how many files are reviewed. Everything else is held in its place by a shape.
 */
function LoadingOverview(props: { title: string; progress: Progress }) {
    const { progress } = props
    // The review's title starts with the number: "#6867 Added sorting to the search results".
    const [, number = "", title = props.title] = /^(#\d+)\s+(.*)$/.exec(props.title) ?? []

    return (
        <article className={styles.overview} aria-busy="true" aria-label="Reading the pull request from GitHub">
            <header className={styles.heading}>
                <div className={styles.headingText}>
                    <h2 className={styles.title}>
                        {title} <span className={styles.number}>{number}</span>
                    </h2>
                    <p className={styles.meta}>
                        <Skeleton width={44} height={16} />
                        <Skeleton width={260} />
                    </p>
                </div>
                {/* The button to come, so the title wraps now as it will with it beside it. */}
                <div className={styles.actions}>
                    <Skeleton width={132} height={31} />
                </div>
            </header>

            <section className={styles.readiness}>
                <dl className={styles.rows}>
                    <ReadinessRow label="Files" icon={<StateIcon progress={progress} />}>
                        {progress.reviewed} of {progress.total} reviewed
                    </ReadinessRow>
                    {["Checks", "Reviews", "Base"].map((label, position) => (
                        <ReadinessRow key={label} label={label} icon={<Skeleton width={12} height={12} />}>
                            <Skeleton width={[180, 130, 210][position] ?? 160} />
                        </ReadinessRow>
                    ))}
                </dl>
            </section>

            <section>
                <h3 className={styles.sectionTitle}>Description</h3>
                <div className={styles.loadingLines}>
                    {["94%", "88%", "91%", "62%"].map((width) => (
                        <Skeleton key={width} width={width} />
                    ))}
                </div>
            </section>
        </article>
    )
}

const MERGE_VERBS: Record<PullRequestOverview["state"], string> = {
    open: "wants to merge",
    merged: "merged",
    closed: "wanted to merge",
}

/** The title, then a line with where the pull request stands, who wants to merge what, and its labels. */
function Heading(props: { overview: PullRequestOverview; labels: ReactNode; labelEdits: LabelEdits }) {
    const { overview } = props

    return (
        <div className={styles.headingText}>
            <h2 className={styles.title}>
                {overview.title} <span className={styles.number}>#{overview.number}</span>
            </h2>
            <div className={styles.meta}>
                <StandingChip overview={overview} />
                <span>
                    <strong>{overview.author}</strong> {MERGE_VERBS[overview.state]} <code>{overview.headBranch}</code>{" "}
                    into <code>{overview.baseBranch}</code>
                </span>
                {props.labels}
            </div>
            <LabelRefusals edits={props.labelEdits} />
        </div>
    )
}
