import { checksOf, type LabelWorkflows, type RepositoryLabel } from "../../../shared/label"
import { worstCheckState, type PullRequestCheck } from "../../../shared/pullRequest"
import { Spinner } from "../../Skeleton"
import ticketStyles from "../tickets/TicketChip.module.css"

import { CheckStateIcon } from "./CheckStateIcon"
import type { LabelEdit } from "./labelEdits"
import styles from "./PullRequestPage.module.css"
import { describeChecks } from "./pullRequestText"
import type { LabelEdits } from "./useLabelEdits"

/**
 * The workflows the repository's labels start, at the foot of the list of checks, where what they run shows up:
 * one row for each, with how its checks on the last commit went and a button that runs it. Running one puts its
 * label on. A label that stays on and is on already is taken off and put back, since its workflow only answers
 * the label being added.
 */
export function WorkflowRuns(props: {
    checks: readonly PullRequestCheck[]
    /** The repository's labels, with what each starts, or undefined while they are read. */
    labels: readonly RepositoryLabel[] | undefined
    error: string | null
    edits: LabelEdits
}) {
    if (!props.labels) {
        return (
            <li className={styles.workflowRunsNote}>
                {props.error ? (
                    `The workflows that labels start could not be read. ${props.error}`
                ) : (
                    <>
                        <Spinner /> Reading the workflows that labels start…
                    </>
                )}
            </li>
        )
    }

    const started = props.labels.flatMap((label) => (label.workflows ? [{ label, workflows: label.workflows }] : []))
    if (started.length === 0) {
        return null
    }

    return (
        <>
            <li className={styles.workflowRunsTitle} role="presentation">
                Workflows that labels start
            </li>
            {started.map(({ label, workflows }) => (
                <WorkflowRun
                    key={label.name}
                    label={label}
                    workflows={workflows}
                    checks={props.checks}
                    edits={props.edits}
                />
            ))}
        </>
    )
}

function WorkflowRun(props: {
    label: RepositoryLabel
    workflows: LabelWorkflows
    checks: readonly PullRequestCheck[]
    edits: LabelEdits
}) {
    const { label, workflows, edits } = props
    const own = checksOf(workflows, props.checks)
    const state = worstCheckState(own)
    const isOn = edits.isOn(label.name)
    const isBusy = edits.isBusy(label.name)
    // Its label is on, and the workflow has yet to start and take it off.
    const isStarting = workflows.takesItselfOff && isOn
    const edit: LabelEdit =
        isOn && !workflows.takesItselfOff ? { kind: "addAgain", name: label.name } : { kind: "add", name: label.name }

    return (
        <li className={styles.workflowRun}>
            <CheckStateIcon state={state ?? "skipped"} label={state ? undefined : "Not run"} />
            {/* The name, then how it went, wrapping under it when the list is narrow. */}
            <span className={styles.workflowRunText}>
                <span className={styles.checkName}>{workflows.starts}</span>{" "}
                <span className={styles.workflowRunState}>
                    {isStarting ? "Starting" : own.length > 0 ? describeChecks(own) : "Not run on this commit"}
                    {!workflows.takesItselfOff && !isOn && (
                        <>
                            {" "}
                            · adds <code>{label.name}</code>, which stays on
                        </>
                    )}
                </span>
            </span>
            <button
                type="button"
                className={ticketStyles.move}
                disabled={isBusy || isStarting}
                onClick={() => void edits.run(edit)}
            >
                {isBusy ? <Spinner /> : own.length > 0 ? "Run again" : "Run"}
            </button>
        </li>
    )
}
