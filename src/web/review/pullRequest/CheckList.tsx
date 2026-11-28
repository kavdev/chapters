import { useEffect, useRef, type ReactNode } from "react"

import { CHECK_STATES_BY_WEIGHT, type PullRequestCheck } from "../../../shared/pullRequest"
import { ChevronDownIcon, ExternalLinkIcon } from "../../icons"
import { useKeptInside } from "../../useKeptInside"

import { CheckStateIcon } from "./CheckStateIcon"
import styles from "./PullRequestPage.module.css"
import { describeChecks } from "./pullRequestText"

/**
 * The checks in a few words, as a button that drops the list of them down. Each check in the list is a link to
 * its page on GitHub. The ones that matter most come first: failed, then running, passed and skipped. What the
 * list is given besides, the workflows that labels start, comes after them.
 */
export function CheckList(props: {
    checks: readonly PullRequestCheck[]
    isOpen: boolean
    onSetOpen: (isOpen: boolean) => void
    /** Says the list is about to be opened, so what comes after the checks is read while the pointer gets there. */
    onWant?: () => void
    children?: ReactNode
}) {
    const { isOpen, onSetOpen } = props
    const container = useRef<HTMLSpanElement>(null)
    const list = useRef<HTMLUListElement>(null)
    const sorted = [...props.checks].sort(
        (left, right) =>
            CHECK_STATES_BY_WEIGHT.indexOf(left.state) - CHECK_STATES_BY_WEIGHT.indexOf(right.state) ||
            left.name.localeCompare(right.name),
    )

    useKeptInside(list, isOpen)

    useEffect(() => {
        if (!isOpen) {
            return
        }

        function closeOnOutsidePress(event: PointerEvent): void {
            if (!container.current?.contains(event.target as Node)) {
                onSetOpen(false)
            }
        }

        document.addEventListener("pointerdown", closeOnOutsidePress)

        return () => document.removeEventListener("pointerdown", closeOnOutsidePress)
    }, [isOpen, onSetOpen])

    return (
        <span className={styles.checkList} ref={container}>
            <button
                type="button"
                className={styles.checkListButton}
                aria-expanded={isOpen}
                onPointerEnter={props.onWant}
                onFocus={props.onWant}
                onClick={() => onSetOpen(!isOpen)}
            >
                {describeChecks(props.checks)} <ChevronDownIcon />
            </button>

            {isOpen && (
                <ul ref={list} className={styles.checks} data-appears="below">
                    {sorted.map((check, position) => {
                        const content = (
                            <>
                                <CheckStateIcon state={check.state} />
                                <span className={styles.checkName}>{check.name}</span>
                                {check.workflow && <span className={styles.checkWorkflow}>{check.workflow}</span>}
                                {check.url && <ExternalLinkIcon />}
                            </>
                        )

                        return (
                            // Two checks can share a name and a workflow, so the position is part of the key.
                            <li key={`${check.workflow ?? ""}/${check.name}/${position}`}>
                                {check.url ? (
                                    <a className={styles.check} href={check.url} target="_blank" rel="noreferrer">
                                        {content}
                                    </a>
                                ) : (
                                    <span className={styles.check}>{content}</span>
                                )}
                            </li>
                        )
                    })}
                    {props.children}
                </ul>
            )}
        </span>
    )
}
