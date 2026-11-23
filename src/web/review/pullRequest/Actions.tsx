import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react"

import { copyText } from "../../copyText"
import { ApproveIcon, CheckIcon, ChevronDownIcon, CopyIcon } from "../../icons"

import { APPROVE_KEY, asSentence, type PullRequestAction, type PullRequestActions } from "./pullRequestActions"
import styles from "./PullRequestPage.module.css"

/** How long the button says that a command was copied. */
const SHOW_COPIED_FOR_MILLISECONDS = 2400

/**
 * What can be done with an open pull request, beside its title: one button for what comes next, and an arrow
 * that drops every action down, each with what it does or why it can't be used right now.
 *
 * Approve asks first, in a dialog that lists what is not ready. The registered actions run nothing themselves:
 * they copy a command, to be pasted wherever the user's agent works on the pull request.
 */
export function Actions(props: {
    actions: PullRequestActions
    /** Whether every file is reviewed and the checks are green. Approving is drawn as the thing to do then. */
    isReadyToApprove: boolean
    isMenuOpen: boolean
    onSetMenuOpen: (isOpen: boolean) => void
    onAskToApprove: () => void
}) {
    const { isMenuOpen, onSetMenuOpen } = props
    const container = useRef<HTMLDivElement>(null)
    const menu = useRef<HTMLDivElement>(null)
    const arrow = useRef<HTMLButtonElement>(null)
    const hintId = useId()
    const menuId = useId()
    /** The command copied a moment ago, and whether the copy worked. */
    const [copied, setCopied] = useState<{ command: string; hasWorked: boolean } | null>(null)

    useEffect(() => {
        if (!copied) {
            return
        }

        const timer = window.setTimeout(() => setCopied(null), SHOW_COPIED_FOR_MILLISECONDS)

        return () => window.clearTimeout(timer)
    }, [copied])

    useEffect(() => {
        if (!isMenuOpen) {
            return
        }

        // The keyboard starts on the first action that can be used.
        menu.current?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus()

        function closeOnOutsidePress(event: PointerEvent): void {
            if (!container.current?.contains(event.target as Node)) {
                onSetMenuOpen(false)
            }
        }

        // The page's own keys rest while a menu is open, Escape among them, so the menu listens for it itself.
        function closeOnEscape(event: globalThis.KeyboardEvent): void {
            if (event.key === "Escape") {
                onSetMenuOpen(false)
            }
        }

        document.addEventListener("pointerdown", closeOnOutsidePress)
        document.addEventListener("keydown", closeOnEscape)

        return () => {
            document.removeEventListener("pointerdown", closeOnOutsidePress)
            document.removeEventListener("keydown", closeOnEscape)
            // The focus was on an item that is gone with the menu. It returns to the arrow that opened it.
            if (document.activeElement === document.body) {
                arrow.current?.focus()
            }
        }
    }, [isMenuOpen, onSetMenuOpen])

    const main = props.actions.actions.find((action) => action.key === props.actions.next)
    if (!main) {
        return null
    }

    function run(action: PullRequestAction): void {
        if (action.reason !== null) {
            return
        }

        onSetMenuOpen(false)
        if (action.command === null) {
            props.onAskToApprove()
        } else {
            setCopied({ command: action.command, hasWorked: copyText(action.command) })
        }
    }

    /** The up and down arrows move through the menu. */
    function moveInMenu(event: KeyboardEvent<HTMLDivElement>): void {
        const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
        const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
        if (step === 0 || items.length === 0) {
            return
        }

        event.preventDefault()
        const current = items.indexOf(document.activeElement as HTMLElement)
        items[(current + step + items.length) % items.length]?.focus()
    }

    const isFilled = main.reason === null && (main.key !== APPROVE_KEY || props.isReadyToApprove)
    const look = `${isFilled ? styles.primary : styles.secondary} ${main.reason === null ? "" : styles.disabled}`
    const hint = copied ? (
        <>
            {copied.hasWorked ? "Copied" : "The clipboard could not be written to. The command is"}{" "}
            <code>{copied.command}</code>.
        </>
    ) : (
        (main.reason ?? (main.command ? `${asSentence(main.note)} Nothing runs here.` : null))
    )

    return (
        <div className={styles.actions} ref={container} data-open={isMenuOpen || undefined}>
            <span className={styles.action} data-copied={copied ? true : undefined}>
                <button
                    type="button"
                    className={`${look} ${styles.splitMain}`}
                    aria-disabled={main.reason !== null}
                    aria-describedby={hint ? hintId : undefined}
                    onClick={() => run(main)}
                >
                    {/*
                     * The button keeps its words' width while it says what a press did, so the title beside it
                     * is not wrapped anew for the two seconds that lasts. The command is named in the hint.
                     */}
                    <span className={`${styles.splitWords} ${copied ? styles.replaced : ""}`}>
                        <ActionIcon action={main} />
                        {main.label}
                        {main.key === APPROVE_KEY && main.reason === null && <kbd>A</kbd>}
                    </span>
                    {copied && (
                        <span className={styles.splitWords} role="status">
                            {copied.hasWorked ? (
                                <>
                                    <CheckIcon /> Copied
                                </>
                            ) : (
                                "Not copied"
                            )}
                        </span>
                    )}
                </button>
                {hint && (
                    <span id={hintId} className={styles.hint} role="tooltip">
                        {hint}
                    </span>
                )}
            </span>
            <button
                ref={arrow}
                type="button"
                className={`${look} ${styles.splitMore}`}
                aria-haspopup="menu"
                aria-expanded={isMenuOpen}
                aria-controls={isMenuOpen ? menuId : undefined}
                aria-label="Everything that can be done with this pull request"
                onClick={() => onSetMenuOpen(!isMenuOpen)}
            >
                <ChevronDownIcon />
            </button>

            {isMenuOpen && (
                <div
                    id={menuId}
                    ref={menu}
                    className={styles.menu}
                    role="menu"
                    data-appears="below"
                    onKeyDown={moveInMenu}
                >
                    {props.actions.actions.map((action) => (
                        <button
                            key={action.key}
                            type="button"
                            role="menuitem"
                            className={styles.menuItem}
                            aria-disabled={action.reason !== null}
                            onClick={() => run(action)}
                        >
                            <span className={styles.menuLabel}>
                                <ActionIcon action={action} />
                                {action.label}
                            </span>
                            {action.key === props.actions.next ? (
                                <span className={styles.menuNext}>next</span>
                            ) : (
                                action.key === APPROVE_KEY && action.reason === null && <kbd>A</kbd>
                            )}
                            <span className={styles.menuNote}>{action.reason ?? action.note}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    )
}

/** Two sheets on an action that copies a command, a circled check on approving, a bare one once it is given. */
function ActionIcon(props: { action: PullRequestAction }) {
    if (props.action.command !== null) {
        return <CopyIcon />
    }

    return props.action.isDone ? <CheckIcon /> : <ApproveIcon />
}
