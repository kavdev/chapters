import {
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent,
    type RefObject,
} from "react"

import {
    arrangeLabels,
    describeWorkflows,
    valueOf,
    type LabelGroup,
    type RepositoryLabel,
} from "../../../shared/label"
import { CheckIcon } from "../../icons"
import { Keys } from "../../Keys"
import { Spinner } from "../../Skeleton"
import settingsStyles from "../SettingsMenu.module.css"
import ticketStyles from "../tickets/TicketChip.module.css"

import type { LabelEdit } from "./labelEdits"
import styles from "./Labels.module.css"
import type { LabelEdits } from "./useLabelEdits"

/** One thing in the picker that the arrows move over and Enter acts on: a choice of a group, or a label's row. */
type PickerItem =
    | { kind: "choice"; label: RepositoryLabel; group: LabelGroup }
    | { kind: "workflow"; label: RepositoryLabel }
    | { kind: "plain"; label: RepositoryLabel }

/** A run of the picker's items under one heading. A group's choices are one switch while nothing is typed. */
type PickerSection = { title: string | null; group: LabelGroup | null; entries: { item: PickerItem; index: number }[] }

/** The filter keeps the keyboard: a press on a choice must not take it away. */
function keepTheKeyboard(event: { preventDefault: () => void }): void {
    event.preventDefault()
}

/** What pressing an item does: a group's label in place of the group's others, or else a label on or off. */
function editFor(item: PickerItem, isOn: (name: string) => boolean): LabelEdit {
    const { name } = item.label
    if (isOn(name)) {
        return { kind: "remove", name }
    }
    if (item.kind === "choice") {
        const from = item.group.labels.map((label) => label.name).filter((other) => other !== name && isOn(other))
        if (from.length > 0) {
            return { kind: "change", name, from }
        }
    }

    return { kind: "add", name }
}

/**
 * The repository's labels to put on the pull request or take off, under the button that opens it. Each press
 * goes to GitHub at once, and the picker stays open for the next.
 *
 * A group of labels that share a prefix (`review: safe`, `review: not safe`) is one switch, since one of them is
 * picked at a time. Labels whose adding runs a workflow come next, each saying what it runs, and the rest after
 * them. Typing narrows them all to one list, where a group's labels are choices of one.
 *
 * It holds the labels that stay on. Running a workflow, which a label that takes itself off is for, and running
 * one again, are done from the list of checks, where what they run shows up.
 */
export function LabelPicker(props: {
    labels: readonly RepositoryLabel[] | undefined
    error: string | null
    edits: LabelEdits
    /** The button that opened the picker. It hangs under it, and the keyboard goes back to it on closing. */
    anchor: RefObject<HTMLButtonElement | null>
    onClose: () => void
}) {
    const { edits, anchor } = props
    const picker = useRef<HTMLDivElement>(null)
    const field = useRef<HTMLInputElement>(null)
    const listId = useId()
    const [typed, setTyped] = useState("")
    const [marked, setMarked] = useState(0)
    // The page draws the picker anew with each change of the labels. Its listeners read the latest close.
    const close = useRef(props.onClose)
    close.current = props.onClose

    const arrangement = useMemo(() => arrangeLabels(props.labels ?? []), [props.labels])
    const filter = typed.trim().toLowerCase()
    const isFiltering = filter !== ""
    const items = useMemo((): PickerItem[] => {
        const matches = (label: RepositoryLabel) => label.name.toLowerCase().includes(filter)

        return [
            ...arrangement.groups.flatMap((group) =>
                group.labels.filter(matches).map((label) => ({ kind: "choice" as const, label, group })),
            ),
            ...arrangement.workflows.filter(matches).map((label) => ({ kind: "workflow" as const, label })),
            ...arrangement.others.filter(matches).map((label) => ({ kind: "plain" as const, label })),
        ]
    }, [arrangement, filter])
    const markedIndex = Math.min(marked, items.length - 1)
    const optionId = (index: number) => `${listId}-${index}`

    // It hangs from the button, and moves left as far as it must to stay inside the overview.
    useLayoutEffect(() => {
        const box = picker.current
        const button = anchor.current
        const bounds = button?.closest("article")?.getBoundingClientRect()
        if (!box || !button || !bounds || !(box.offsetParent instanceof HTMLElement)) {
            return
        }

        const wanted = button.getBoundingClientRect().left
        const left = Math.max(bounds.left, Math.min(wanted, bounds.right - box.offsetWidth))
        box.style.left = `${left - box.offsetParent.getBoundingClientRect().left}px`
    }, [anchor])

    useEffect(() => {
        field.current?.focus()

        function closeOnOutsidePress(event: PointerEvent): void {
            const target = event.target as Node
            if (!picker.current?.contains(target) && !anchor.current?.contains(target)) {
                close.current()
            }
        }

        document.addEventListener("pointerdown", closeOnOutsidePress)

        return () => {
            document.removeEventListener("pointerdown", closeOnOutsidePress)
            // The keyboard was in the picker, which is gone. It goes back to the button that opened it.
            if (document.activeElement === document.body) {
                anchor.current?.focus()
            }
        }
    }, [anchor])

    useEffect(() => {
        document.getElementById(`${listId}-${markedIndex}`)?.scrollIntoView({ block: "nearest" })
    }, [listId, markedIndex])

    function isItemBusy(item: PickerItem): boolean {
        return item.kind === "choice"
            ? item.group.labels.some((label) => edits.isBusy(label.name))
            : edits.isBusy(item.label.name)
    }

    function press(item: PickerItem): void {
        if (isItemBusy(item)) {
            return
        }

        void edits.run(editFor(item, edits.isOn))
    }

    function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
        if (event.key === "Escape") {
            event.preventDefault()
            close.current()
        } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && items.length > 0) {
            event.preventDefault()
            const step = event.key === "ArrowDown" ? 1 : -1
            setMarked((markedIndex + step + items.length) % items.length)
        } else if (event.key === "Enter" && event.target === field.current) {
            event.preventDefault()
            const item = items[markedIndex]
            if (item) {
                press(item)
            }
        }
    }

    const indexed = items.map((item, index) => ({ item, index }))
    const sections: PickerSection[] = isFiltering
        ? [{ title: null, group: null, entries: indexed }]
        : [
              ...arrangement.groups.map((group) => ({
                  title: `${group.prefix}:`,
                  group,
                  entries: indexed.filter((entry) => entry.item.kind === "choice" && entry.item.group === group),
              })),
              {
                  title: "Starts a workflow",
                  group: null,
                  entries: indexed.filter((entry) => entry.item.kind === "workflow"),
              },
              {
                  // The others need no heading when there is nothing else to tell them from.
                  title: arrangement.groups.length > 0 || arrangement.workflows.length > 0 ? "Other" : null,
                  group: null,
                  entries: indexed.filter((entry) => entry.item.kind === "plain"),
              },
          ]

    function row(entry: { item: PickerItem; index: number }) {
        const { item, index } = entry
        const { label } = item
        const isOn = edits.isOn(label.name)
        const isBusy = isItemBusy(item)

        return (
            <div
                key={label.name}
                id={optionId(index)}
                role="option"
                aria-selected={isOn}
                aria-disabled={isBusy}
                className={styles.row}
                data-marked={index === markedIndex || undefined}
                onPointerMove={() => setMarked(index)}
                onClick={() => press(item)}
            >
                <span className={styles.mark}>
                    {item.kind === "choice" ? (
                        <span className={styles.radio} data-on={isOn || undefined} />
                    ) : (
                        isOn && <CheckIcon />
                    )}
                </span>
                <span className={styles.rowName}>
                    <span className={ticketStyles.dot} style={{ background: `#${label.color}` }} />
                    <span className={styles.name}>{label.name}</span>
                    {item.kind !== "workflow" && label.description && (
                        <span className={styles.description}>{label.description}</span>
                    )}
                </span>
                {label.workflows && item.kind === "workflow" && (
                    <span className={styles.workflowLine}>{describeWorkflows(label.workflows)}</span>
                )}
            </div>
        )
    }

    function choices(group: LabelGroup, entries: PickerSection["entries"]) {
        return (
            <div className={`${settingsStyles.segmented} ${styles.choices}`} role="group" aria-label={group.prefix}>
                {entries.map(({ item, index }) => {
                    const isOn = edits.isOn(item.label.name)

                    return (
                        <button
                            key={item.label.name}
                            type="button"
                            id={optionId(index)}
                            role="option"
                            tabIndex={-1}
                            aria-selected={isOn}
                            aria-disabled={isItemBusy(item)}
                            className={isOn ? settingsStyles.selected : undefined}
                            data-marked={index === markedIndex || undefined}
                            onPointerMove={() => setMarked(index)}
                            onMouseDown={keepTheKeyboard}
                            onClick={() => press(item)}
                        >
                            <span className={ticketStyles.dot} style={{ background: `#${item.label.color}` }} />
                            {valueOf(item.label.name)}
                        </button>
                    )
                })}
            </div>
        )
    }

    let content
    if (props.error && !props.labels) {
        content = <p className={styles.status}>GitHub's labels could not be read. {props.error}</p>
    } else if (!props.labels) {
        content = (
            <p className={styles.status}>
                <Spinner /> Reading the repository's labels…
            </p>
        )
    } else if (items.length === 0) {
        content = (
            <p className={styles.status}>
                {isFiltering ? `No label has “${typed.trim()}” in its name.` : "The repository has no labels."}
            </p>
        )
    } else {
        content = sections
            .filter((section) => section.entries.length > 0)
            .map((section) => (
                <div key={section.title ?? "labels"} className={styles.section}>
                    {section.title && <div className={styles.sectionTitle}>{section.title}</div>}
                    {section.group ? choices(section.group, section.entries) : section.entries.map(row)}
                </div>
            ))
    }

    return (
        <div
            ref={picker}
            className={styles.picker}
            role="dialog"
            aria-label="Labels"
            data-appears="below"
            onKeyDown={onKeyDown}
        >
            <div className={styles.filter}>
                <input
                    ref={field}
                    type="text"
                    value={typed}
                    placeholder="Filter labels"
                    aria-label="Filter labels"
                    role="combobox"
                    aria-expanded="true"
                    aria-controls={listId}
                    aria-activedescendant={items.length > 0 ? optionId(markedIndex) : undefined}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => {
                        setTyped(event.target.value)
                        setMarked(0)
                    }}
                />
                <Keys>⇧L</Keys>
            </div>
            <div id={listId} className={styles.list} role="listbox" aria-label="Labels" aria-multiselectable="true">
                {content}
            </div>
            <div className={styles.footer}>
                <span>
                    <Keys>↑</Keys> <Keys>↓</Keys> move
                </span>
                <span>
                    <Keys>↵</Keys> toggle
                </span>
                <span>
                    <Keys>Esc</Keys> close
                </span>
            </div>
        </div>
    )
}
