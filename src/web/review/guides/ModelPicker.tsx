import { useEffect, useRef, useState } from "react"

import {
    GUIDE_EFFORT_NAMES,
    GUIDE_EFFORTS,
    GUIDE_MODEL_NAMES,
    GUIDE_MODELS,
    type GuideEffort,
    type GuideModel,
} from "../../../shared/review"
import { CheckIcon, ChevronUpIcon, SparkIcon } from "../../icons"

import styles from "./ModelPicker.module.css"

type ModelPickerProps = {
    model: GuideModel
    effort: GuideEffort
    /** What the choice is for, shown when the button is pointed at. */
    title?: string
    /** Drawn small and without a frame, as one of the buttons under a note's box. */
    isCompact?: boolean
    onChange: (model: GuideModel, effort: GuideEffort) => void
}

/**
 * Picks who writes a guide: one list of every model at every effort, each with the maker's mark, behind a button
 * that shows the current choice. It sits at the foot of the guide dialog, so its list opens upward.
 */
export function ModelPicker(props: ModelPickerProps) {
    const [isOpen, setIsOpen] = useState(false)
    const container = useRef<HTMLDivElement>(null)

    useEffect(() => {
        if (!isOpen) {
            return
        }

        function closeOnOutsidePress(event: PointerEvent): void {
            if (!container.current?.contains(event.target as Node)) {
                setIsOpen(false)
            }
        }

        document.addEventListener("pointerdown", closeOnOutsidePress)

        return () => document.removeEventListener("pointerdown", closeOnOutsidePress)
    }, [isOpen])

    return (
        <div
            className={`${styles.picker} ${props.isCompact ? styles.compact : ""}`}
            ref={container}
            onKeyDown={(event) => {
                // Escape closes the list first. Only with the list closed does it reach the dialog around it.
                if (event.key === "Escape" && isOpen) {
                    event.preventDefault()
                    event.stopPropagation()
                    setIsOpen(false)
                }
            }}
        >
            <button
                type="button"
                className={styles.trigger}
                aria-haspopup="listbox"
                aria-expanded={isOpen}
                title={props.title ?? "The model that writes the guides, and how hard it thinks"}
                onClick={() => setIsOpen(!isOpen)}
            >
                <SparkIcon />
                <span className={styles.modelName}>{GUIDE_MODELS[props.model].label}</span>
                <span className={styles.effort}>{GUIDE_EFFORTS[props.effort]}</span>
                <ChevronUpIcon />
            </button>

            {isOpen && (
                <ul className={styles.list} role="listbox" aria-label="Model and effort">
                    {GUIDE_MODEL_NAMES.flatMap((model) =>
                        GUIDE_EFFORT_NAMES.map((effort) => {
                            const isSelected = model === props.model && effort === props.effort

                            return (
                                <li key={`${model}:${effort}`} role="option" aria-selected={isSelected}>
                                    <button
                                        type="button"
                                        className={styles.option}
                                        onClick={() => {
                                            props.onChange(model, effort)
                                            setIsOpen(false)
                                        }}
                                    >
                                        <SparkIcon />
                                        <span className={styles.modelName}>{GUIDE_MODELS[model].label}</span>
                                        <span className={styles.effort}>{GUIDE_EFFORTS[effort]}</span>
                                        <span className={styles.check}>{isSelected && <CheckIcon />}</span>
                                    </button>
                                </li>
                            )
                        }),
                    )}
                </ul>
            )}
        </div>
    )
}
