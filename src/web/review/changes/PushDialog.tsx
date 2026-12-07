import { useMutation, useQuery } from "@tanstack/react-query"
import { useRef } from "react"

import type { PushedCommit, PushPlan } from "../../../shared/change"
import { queryClient, trpc } from "../../api"
import { CopyButton } from "../../CopyButton"
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "../../Dialog"
import { count, shortSha } from "../../format"
import { Spinner } from "../../Skeleton"
// The buttons of the dialog that writes guides, so that every dialog that starts something reads the same.
import guideStyles from "../guides/GuideDialog.module.css"

import { pushLabel, whyNotPushable } from "./changes"
import styles from "./PushDialog.module.css"

type PushDialogProps = {
    reviewId: string
    /** True for a review of a pull request, whose changes are pushed. A local branch is moved by the reader. */
    isPullRequest: boolean
    onClose: () => void
}

/** Commits of a push, oldest first, each as its short SHA and its subject. */
function CommitList(props: { title: string; commits: readonly PushedCommit[]; areLost?: boolean }) {
    return (
        <section className={styles.commits}>
            <h3 className={guideStyles.legend}>{props.title}</h3>
            <ol className={props.areLost ? styles.lost : ""}>
                {props.commits.map((commit) => (
                    <li key={commit.sha}>
                        <code>{shortSha(commit.sha)}</code>
                        <span>{commit.subject}</span>
                    </li>
                ))}
            </ol>
        </section>
    )
}

/** Where the changes go and what that does to the branch, in a sentence or two. */
function describeTarget(plan: PushPlan): string | null {
    const { target } = plan
    if (target.kind === "pullRequest") {
        return plan.replaced.length === 0
            ? `To ${target.branch} of ${target.repository} on GitHub. The commits go on top of the branch, and nothing it has is rewritten.`
            : `To ${target.branch} of ${target.repository} on GitHub. The branch is rewritten: Claude's commits take the place of the ones it loses. The push goes through only while the branch is still where Claude started from.`
    }
    if (target.kind === "branch") {
        return `Chapters moves no branch of yours. This command puts ${target.branch} on Claude's changes, and the review shows the branch itself again once it is there.`
    }

    return null
}

/**
 * What putting Claude's changes on the branch would do, read afresh each time it is opened, and the one question
 * asked before anything leaves this computer.
 *
 * - For a pull request it lists the commits the branch gets and, after a rewrite, the ones it loses. Its button
 *   pushes exactly the head that is listed.
 * - For a local branch it gives the command that moves the branch, to copy and run.
 * - A branch that has moved since the changes were made, a closed pull request and a fork's branch are not pushed
 *   to, and the dialog says why.
 */
export function PushDialog(props: PushDialogProps) {
    const { reviewId } = props
    const dialog = useRef<HTMLDialogElement>(null)
    const planQuery = useQuery(trpc.changes.pushPlan.queryOptions({ reviewId }, { staleTime: 0, gcTime: 0 }))
    const plan = planQuery.data
    const push = useMutation(
        trpc.changes.push.mutationOptions({
            onSuccess: () => {
                void queryClient.invalidateQueries(trpc.changes.state.queryFilter({ reviewId }))
                // GitHub is asked again at once, which is what brings the pushed head into the review.
                void queryClient.invalidateQueries(trpc.pullRequest.overview.queryFilter({ reviewId }))
                dialog.current?.close()
            },
        }),
    )
    const blocker = plan ? whyNotPushable(plan) : null
    const target = plan?.target
    const isUpToDate = plan !== undefined && plan.commits.length === 0 && plan.replaced.length === 0

    return (
        <Dialog ref={dialog} className={styles.dialog} startsOn="dialog" onClose={props.onClose}>
            <DialogHeader>
                <DialogTitle>
                    {props.isPullRequest ? "Push Claude's changes" : "Move the branch to Claude's changes"}
                </DialogTitle>
            </DialogHeader>

            <div className={styles.body}>
                {planQuery.isPending && (
                    <p className={styles.reading} role="status">
                        <Spinner /> Reading where the branch is now…
                    </p>
                )}
                {planQuery.isError && (
                    <p className={styles.blocker} role="alert">
                        What this would do could not be read. {planQuery.error.message}
                    </p>
                )}
                {plan && blocker && (
                    <p className={styles.blocker} role="alert">
                        {blocker}
                    </p>
                )}
                {plan && !blocker && <p className={styles.about}>{describeTarget(plan)}</p>}
                {plan && !blocker && target?.kind === "branch" && (
                    <div className={styles.command}>
                        <code>{target.command}</code>
                        <CopyButton text={target.command} label="Copy the command" />
                    </div>
                )}
                {isUpToDate && <p className={styles.about}>The branch has these changes already.</p>}
                {plan && plan.commits.length > 0 && <CommitList title="The branch gets" commits={plan.commits} />}
                {plan && plan.replaced.length > 0 && (
                    <CommitList title="The branch loses" commits={plan.replaced} areLost />
                )}
                {plan && plan.uncommittedPaths.length > 0 && (
                    <p className={styles.warning}>
                        Claude left {count(plan.uncommittedPaths.length, "file", "files")} changed and not committed,
                        which {plan.uncommittedPaths.length === 1 ? "is" : "are"} not part of this:{" "}
                        {plan.uncommittedPaths.join(", ")}
                    </p>
                )}
            </div>

            <DialogFooter>
                {push.error && (
                    <span className={styles.failure} role="alert">
                        Not pushed. {push.error.message}
                    </span>
                )}
                <span className={guideStyles.spacer} />
                <button type="button" className={guideStyles.cancel} onClick={() => dialog.current?.close()}>
                    {target?.kind === "pullRequest" && !blocker ? "Cancel" : "Close"}
                </button>
                {plan && target?.kind === "pullRequest" && (
                    <button
                        type="button"
                        className={guideStyles.confirm}
                        disabled={blocker !== null || isUpToDate || push.isPending}
                        onClick={() => push.mutate({ reviewId, headSha: plan.headSha })}
                    >
                        {push.isPending ? "Pushing…" : pushLabel(plan)}
                    </button>
                )}
            </DialogFooter>
        </Dialog>
    )
}
