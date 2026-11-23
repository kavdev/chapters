import { useState } from "react"

import type { PullRequestOverview } from "../../../shared/pullRequest"
import type { Settings, SettingsPatch } from "../../../shared/review"
import type { Progress } from "../../../shared/reviewState"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { Skeleton, Spinner } from "../../Skeleton"
import { ExternalLinkIcon, SidebarIcon } from "../../icons"
import { useShortcuts } from "../../useShortcuts"
import paneStyles from "../ChangePane.module.css"
import { StateIcon } from "../StateIcon"

import { Conversation } from "./Conversation"
import styles from "./PullRequestPage.module.css"
import { StandingChip } from "./PullRequestStatus"
import { Readiness } from "./Readiness"
import { ReadinessRow } from "./ReadinessRow"

type PullRequestPageProps = {
    /** The pull request as GitHub has it, or undefined until it has been read. */
    overview: PullRequestOverview | undefined
    /** Why GitHub could not be read, when it couldn't. What was read before stays on screen. */
    error: string | null
    /** True while `overview` is the last reading and GitHub is being asked again. */
    isStale: boolean
    /** The review's title, which is on hand before GitHub has answered: "#6867 Added sorting to the search…". */
    title: string
    /** How much of the review's files are marked as reviewed. */
    progress: Progress
    /** Shows every chapter's files in the rail, or hides them all when they are all shown. */
    onToggleAllRailFiles: () => void
    /** Opens the dialog that writes guides for the review's commits. */
    onAskForGuides: () => void
    settings: Settings
    /** The number of the commit that closing the overview returns to. */
    commitNumber: number
    onClose: () => void
    onGoToChapter: (number: number) => void
    onChangeSettings: (changes: SettingsPatch) => void
}

/**
 * The pull request overview, shown in place of a commit: the title, where the pull request stands, then its
 * description and the conversation under it.
 *
 * `O` or Escape returns to the commit that was open.
 */
export function PullRequestPage(props: PullRequestPageProps) {
    const { overview, progress, settings } = props
    const [isCheckListOpen, setIsCheckListOpen] = useState(false)

    // The keys 1 to 9 open those chapters, as they do while a commit is on screen.
    const chapterKeys = Object.fromEntries(
        Array.from({ length: 9 }, (_unused, index) => [String(index + 1), () => props.onGoToChapter(index + 1)]),
    )

    useShortcuts({
        o: props.onClose,
        // The rail's own buttons show these keys, so they work here as they do beside a commit.
        C: props.onToggleAllRailFiles,
        g: props.onAskForGuides,
        // Escape closes the innermost thing that is open: the list of checks first, then the overview.
        Escape: () => {
            if (isCheckListOpen) {
                setIsCheckListOpen(false)
            } else {
                props.onClose()
            }
        },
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
                <span className={paneStyles.position}>Pull request{overview ? ` #${overview.number}` : ""}</span>
                {props.isStale && !props.error && (
                    <span className={styles.refreshing}>
                        <Spinner /> Checking GitHub…
                    </span>
                )}
                <span className={paneStyles.spacer} />
                {overview && (
                    <a className={styles.toolbarLink} href={overview.url} target="_blank" rel="noreferrer">
                        Open on GitHub <ExternalLinkIcon />
                    </a>
                )}
                <button type="button" className={paneStyles.toolbarButton} onClick={props.onClose}>
                    Back to commit {props.commitNumber} <kbd>O</kbd>
                </button>
            </div>

            {props.error && (
                <div className={`${paneStyles.notice} ${paneStyles.noticeError}`} role="alert">
                    GitHub could not be read{overview ? ", so this may be out of date" : ""}. {props.error}
                </div>
            )}

            <div className={paneStyles.scroller}>
                {!overview && !props.error && <LoadingOverview title={props.title} progress={progress} />}
                {overview && (
                    <article className={styles.overview}>
                        <Heading overview={overview} />

                        <section className={styles.readiness} aria-label="Where it stands">
                            <Readiness
                                overview={overview}
                                progress={progress}
                                isCheckListOpen={isCheckListOpen}
                                onSetCheckListOpen={setIsCheckListOpen}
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

                        <Conversation entries={overview.conversation} />
                    </article>
                )}
            </div>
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
            <header>
                <h2 className={styles.title}>
                    {title} <span className={styles.number}>{number}</span>
                </h2>
                <p className={styles.meta}>
                    <Skeleton width={44} height={16} />
                    <Skeleton width={260} />
                </p>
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

function Heading(props: { overview: PullRequestOverview }) {
    const { overview } = props

    return (
        <header>
            <h2 className={styles.title}>
                {overview.title} <span className={styles.number}>#{overview.number}</span>
            </h2>
            <p className={styles.meta}>
                <StandingChip overview={overview} />
                <span>
                    <strong>{overview.author}</strong> {MERGE_VERBS[overview.state]} <code>{overview.headBranch}</code>{" "}
                    into <code>{overview.baseBranch}</code>
                </span>
                {overview.labels.map((label) => (
                    <span key={label} className={styles.label}>
                        {label}
                    </span>
                ))}
            </p>
        </header>
    )
}
