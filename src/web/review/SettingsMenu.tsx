import { useEffect, useRef, useState } from "react"

import type { Settings, SettingsPatch } from "../../shared/review"

import { SettingsIcon } from "../icons"
import { Keys } from "../Keys"
import { isTouchScreen } from "../phone"
import { useShortcuts } from "../useShortcuts"

import styles from "./SettingsMenu.module.css"

/** Something the toolbar does that a phone's toolbar has no room for, offered in the menu instead. */
export type MenuAction = {
    label: string
    /** Claude's orange for what asks Claude, GitHub's violet for what is posted there. */
    tone?: "ask" | "github"
    onSelect: () => void
}

type SettingsMenuProps = {
    settings: Settings
    onChange: (changes: SettingsPatch) => void
    /**
     * In the phone layout: what the toolbar would hold if it had room. The menu then starts with these, and has the
     * diff layout switch inside it instead of beside it. On a touch screen it leaves out the list of keys.
     */
    phoneActions?: MenuAction[]
}

type ToggleKey =
    | "groupByGuide"
    | "groupByTicket"
    | "foldReviewed"
    | "wrapLines"
    | "hideReviewed"
    | "foldTests"
    | "foldStories"
    | "foldGenerated"

const TOGGLES: { key: ToggleKey; label: string }[] = [
    { key: "groupByGuide", label: "Group files by guide" },
    { key: "groupByTicket", label: "Group chapters by ticket" },
    { key: "foldReviewed", label: "Fold reviewed chapters" },
    { key: "wrapLines", label: "Wrap lines" },
    { key: "hideReviewed", label: "Hide reviewed files" },
    { key: "foldTests", label: "Fold tests" },
    { key: "foldStories", label: "Fold stories" },
    { key: "foldGenerated", label: "Fold generated files" },
]

/** The page's keyboard shortcuts, listed at the foot of the menu so they can be looked up. */
const SHORTCUTS: [keys: string, action: string][] = [
    ["J / K", "Next / previous commit"],
    ["Shift J / K", "Next / previous commit with files left to review"],
    ["1 – 9", "Go to that chapter"],
    ["N", "Go to a chapter by number"],
    ["↓ / ↑", "Next / previous file"],
    ["Space", "Fold or unfold the file"],
    ["F", "Fold or unfold every file"],
    ["U", "Split or unified diff"],
    ["R", "Mark the file reviewed"],
    ["S", "Open the file's story"],
    ["D", "Show what changed since you reviewed the file"],
    ["C", "Show or hide this chapter's files in the list"],
    ["Shift C", "Show or hide every chapter's files"],
    ["[", "Show or hide the chapter list"],
    ["/", "Search the code at this commit"],
    ["Shift E", "Open the commit in VS Code"],
    ["X", "Pick a line: under the pointer, or the file's first"],
    ["↓ ↑ ← →", "With a line picked: move it (Esc lets go)"],
    ["M", "Write a note on the picked line, or else the file"],
    ["Shift M", "Write a note on the commit"],
    ["Ctrl M", "Ask Claude about the picked line, or else the file"],
    ["Ctrl Shift M", "Ask Claude about the commit"],
    ["Alt M", "Comment on GitHub on the picked line, or the file"],
    ["Alt Shift M", "Comment on GitHub on the commit"],
    ["T", "Notes: copy them for an agent"],
    ["Shift T", "Go through the notes one by one"],
    [". / ,", "Going through the notes: next / previous"],
    ["W", "Open threads: what waits on you, on Claude, or to be sent"],
    ["Ctrl ↵", "In Notes: copy the ticked. In Write guides or Take screens: start"],
    ["L", "The tickets' Linear project"],
    ["G", "Write guides"],
    ["Shift S", "Take screens"],
    ["Shift ← / →", "A commit's screens: the one before / after (← → in the large view)"],
    ["O", "Pull request overview, and back (A in it: approve)"],
    ["Shift L", "In the overview: the pull request's labels"],
    ["Shift ↑ / ↓", "The pull request above / below in the stack"],
    ["?", "This list"],
]

/** The diff layout switch and the display options behind the settings button. */
export function SettingsMenu(props: SettingsMenuProps) {
    const { settings, onChange } = props
    const [isOpen, setIsOpen] = useState(false)
    const container = useRef<HTMLDivElement>(null)
    const trigger = useRef<HTMLButtonElement>(null)

    // The list of keys is the one place they can be looked up, so it has a key of its own.
    useShortcuts({
        "?": () => {
            setIsOpen(true)
            // From the button, Tab goes on into the menu.
            trigger.current?.focus()
        },
    })

    useEffect(() => {
        if (!isOpen) {
            return
        }

        function closeOnOutsidePress(event: PointerEvent): void {
            if (!container.current?.contains(event.target as Node)) {
                setIsOpen(false)
            }
        }
        // The key that opens the menu closes it too. The page's own keys rest while a menu is open.
        function closeOnEscape(event: KeyboardEvent): void {
            if (event.key === "Escape" || event.key === "?") {
                setIsOpen(false)
            }
        }

        document.addEventListener("pointerdown", closeOnOutsidePress)
        document.addEventListener("keydown", closeOnEscape)

        return () => {
            document.removeEventListener("pointerdown", closeOnOutsidePress)
            document.removeEventListener("keydown", closeOnEscape)
        }
    }, [isOpen])

    const { phoneActions } = props
    const layoutSwitch = (
        <div className={styles.segmented} role="group" aria-label="Diff layout">
            {(["split", "unified"] as const).map((diffStyle) => (
                <button
                    key={diffStyle}
                    type="button"
                    className={settings.diffStyle === diffStyle ? styles.selected : ""}
                    aria-pressed={settings.diffStyle === diffStyle}
                    title={`${diffStyle === "split" ? "Old and new side by side" : "Old and new in one column"} (U)`}
                    onClick={() => onChange({ diffStyle })}
                >
                    {diffStyle === "split" ? "Split" : "Unified"}
                </button>
            ))}
        </div>
    )

    return (
        <div className={styles.container} ref={container}>
            {!phoneActions && layoutSwitch}

            <button
                type="button"
                ref={trigger}
                className={styles.trigger}
                aria-haspopup="true"
                aria-expanded={isOpen}
                aria-label="Display settings and keys"
                title="Display settings and keys (?)"
                onClick={() => setIsOpen(!isOpen)}
            >
                <SettingsIcon />
            </button>

            {isOpen && (
                <div className={styles.menu} data-appears="below">
                    {phoneActions && (
                        <>
                            {phoneActions.map((action) => (
                                <button
                                    key={action.label}
                                    type="button"
                                    className={`${styles.action} ${action.tone ? styles[action.tone] : ""}`}
                                    onClick={() => {
                                        setIsOpen(false)
                                        action.onSelect()
                                    }}
                                >
                                    {action.label}
                                </button>
                            ))}
                            <div className={`${styles.option} ${styles.layout}`}>
                                <span>Diff layout</span>
                                {layoutSwitch}
                            </div>
                        </>
                    )}
                    {TOGGLES.map((toggle) => (
                        <label key={toggle.key} className={styles.option}>
                            <span>{toggle.label}</span>
                            <input
                                type="checkbox"
                                checked={settings[toggle.key]}
                                onChange={(event) => onChange({ [toggle.key]: event.target.checked })}
                            />
                        </label>
                    ))}
                    {!(phoneActions && isTouchScreen()) && (
                        <dl className={styles.shortcuts}>
                            {SHORTCUTS.map(([keys, action]) => (
                                <div key={keys}>
                                    <dt>
                                        <Keys>{keys}</Keys>
                                    </dt>
                                    <dd>{action}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                </div>
            )}
        </div>
    )
}
