import type { ReactNode } from "react"

/** A 16 pixel line icon in the current text color. Decorative: the button around it carries the label. */
function Icon(props: { children: ReactNode }) {
    return (
        <svg
            viewBox="0 0 16 16"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {props.children}
        </svg>
    )
}

/** A window with a column down its left side. */
export function SidebarIcon() {
    return (
        <Icon>
            <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" />
            <path d="M6 2.75v10.5" />
        </Icon>
    )
}

/** Two sliders. */
export function SettingsIcon() {
    return (
        <Icon>
            <path d="M2 5h5.5M12.5 5H14M2 11h1.5M8.5 11H14" />
            <circle cx="10" cy="5" r="2" />
            <circle cx="6" cy="11" r="2" />
        </Icon>
    )
}

export function ChevronUpIcon() {
    return (
        <Icon>
            <path d="M4 10l4-4 4 4" />
        </Icon>
    )
}

export function ChevronDownIcon() {
    return (
        <Icon>
            <path d="M4 6l4 4 4-4" />
        </Icon>
    )
}

export function ChevronLeftIcon() {
    return (
        <Icon>
            <path d="M10 4l-4 4 4 4" />
        </Icon>
    )
}

export function ChevronRightIcon() {
    return (
        <Icon>
            <path d="M6 4l4 4-4 4" />
        </Icon>
    )
}

/** Four corners pointing out, for showing something larger. */
export function ExpandIcon() {
    return (
        <Icon>
            <path d="M2.75 6V2.75H6M10 2.75h3.25V6M13.25 10v3.25H10M6 13.25H2.75V10" />
        </Icon>
    )
}

/** Two arrowheads pointing apart, on what is dragged from side to side. */
export function ChevronsLeftRightIcon() {
    return (
        <Icon>
            <path d="m5.5 4.5-3.5 3.5 3.5 3.5M10.5 4.5l3.5 3.5-3.5 3.5" />
        </Icon>
    )
}

/** Two overlapping sheets. */
export function CopyIcon() {
    return (
        <Icon>
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
            <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
        </Icon>
    )
}

export function CheckIcon() {
    return (
        <Icon>
            <path d="M3.5 8.5l3 3 6-7" />
        </Icon>
    )
}

/** A check in a circle, for giving an approval. The bare check is for one that is given. */
export function ApproveIcon() {
    return (
        <Icon>
            <circle cx="8" cy="8" r="6.25" />
            <path d="M5.25 8.25l2 2 3.5-4.25" />
        </Icon>
    )
}

export function SearchIcon() {
    return (
        <Icon>
            <circle cx="7" cy="7" r="4.25" />
            <path d="M10.25 10.25L13.5 13.5" />
        </Icon>
    )
}

/** Two angle brackets, for "open in the code editor". */
export function EditorIcon() {
    return (
        <Icon>
            <path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5" />
        </Icon>
    )
}

/** An arrow leaving a box, for a link that opens somewhere else. */
export function ExternalLinkIcon() {
    return (
        <Icon>
            <path d="M9.5 2.5h4v4M13.5 2.5L7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" />
        </Icon>
    )
}

/** A speech bubble, at the start of a note's heading: the mark of what the reader wrote. */
export function ChatIcon() {
    return (
        <Icon>
            <path d="M3.75 2.75h8.5a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2H7.5l-3.25 2.5v-2.5h-.5a2 2 0 0 1-2-2v-4.5a2 2 0 0 1 2-2z" />
        </Icon>
    )
}

export function CloseIcon() {
    return (
        <Icon>
            <path d="M4 4l8 8M12 4l-8 8" />
        </Icon>
    )
}

/**
 * A many-pointed spark in Claude's orange, shown beside a Claude model's name and on a commit that has a guide.
 * `isMuted` draws it in the current text color instead, for a guide still being written.
 */
export function SparkIcon(props: { isMuted?: boolean }) {
    const rays = [0, 30, 60, 90, 120, 150]

    return (
        <svg
            viewBox="0 0 16 16"
            width="16"
            height="16"
            fill="none"
            stroke={props.isMuted ? "currentColor" : "#d97757"}
            strokeWidth="1.7"
            strokeLinecap="round"
            aria-hidden="true"
        >
            {rays.map((angle) => (
                <path key={angle} d="M8 1.75v12.5" transform={`rotate(${angle} 8 8)`} />
            ))}
        </svg>
    )
}

/** Two screens, one behind the other: the app before a commit and after it. */
export function ScreensIcon() {
    return (
        <Icon>
            <rect x="1.75" y="2.75" width="9" height="7" rx="1.5" />
            <path d="M13 6.25h.25a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H6.75a1 1 0 0 1-1-1V12" />
        </Icon>
    )
}

/** A speech bubble with a plus at its corner, for writing a note on something. */
export function NoteIcon() {
    return (
        <Icon>
            <path d="M13.75 6.75v-2a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v4.5a2 2 0 0 0 2 2h.5v2.5l3.25-2.5h1" />
            <path d="M12.25 9.25v4.5M10 11.5h4.5" />
        </Icon>
    )
}

/** A tag with a plus at its corner, as the note's bubble has, for putting a label on a pull request. */
export function AddLabelIcon() {
    return (
        <Icon>
            <path d="M13.75 6.75v-2a2 2 0 0 0-2-2H7.6a2 2 0 0 0-1.4.57L2.3 6.2a1.1 1.1 0 0 0 0 1.6l3.9 2.88a2 2 0 0 0 1.4.57h.9" />
            <path d="M6.5 7h.01" />
            <path d="M12.25 9.25v4.5M10 11.5h4.5" />
        </Icon>
    )
}

/** GitHub's mark, for what comes from GitHub and what is done there. */
export function GitHubIcon() {
    return (
        <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
            <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
        </svg>
    )
}
