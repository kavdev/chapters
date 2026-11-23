import {
    Children,
    isValidElement,
    useEffect,
    useRef,
    useState,
    type AnchorHTMLAttributes,
    type ImgHTMLAttributes,
    type MouseEvent,
    type ReactNode,
} from "react"
import { createPortal } from "react-dom"

import { GITHUB_ATTACHMENT_PATH, isGitHubAttachment, loomRecordingOf } from "../shared/pullRequest"

import { CloseIcon } from "./icons"
import { runtime } from "./runtime"
import styles from "./TextMedia.module.css"

/**
 * Where a picture or a video is loaded from. One attached on GitHub is only given to a signed-in user there, so
 * it is asked of the Chapters server, which loads it with the GitHub CLI's login. Any other loads as it is.
 */
function mediaSource(source: string | undefined): string | undefined {
    if (!source || !isGitHubAttachment(source)) {
        return source
    }

    return `${runtime.serverUrl}${GITHUB_ATTACHMENT_PATH}?url=${encodeURIComponent(source)}`
}

/**
 * A picture or a player shown large over the dimmed page. Escape, the X, or a click anywhere outside what is
 * shown closes it.
 *
 * It is drawn at the end of the page, not where it was opened from: a dialog may not stand inside a paragraph.
 */
function Lightbox(props: { label: string; onClose: () => void; children: ReactNode }) {
    const dialog = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        dialog.current?.showModal()
    }, [])

    return createPortal(
        <dialog
            ref={dialog}
            className={styles.lightbox}
            aria-label={props.label}
            onClose={props.onClose}
            onClick={(event) => {
                // A click in here is not also a click on what opened it, which would open it again.
                event.stopPropagation()
                // The dialog element itself is what is clicked on beside the picture or the player.
                if (event.target === dialog.current) {
                    dialog.current.close()
                }
            }}
        >
            <button
                type="button"
                className={styles.lightboxClose}
                aria-label="Close"
                onClick={() => dialog.current?.close()}
            >
                <CloseIcon />
            </button>
            {props.children}
        </dialog>,
        document.body,
    )
}

/**
 * A picture in a pull request's text. It is drawn no wider than a player and no taller than a screenful of
 * reading: a long screenshot is cut off with a fade and says so. A click shows the whole picture, large.
 *
 * A picture inside a link belongs to the link, and a click on it does what the link does.
 */
export function TextImage(props: ImgHTMLAttributes<HTMLImageElement>) {
    const source = mediaSource(props.src)
    const frame = useRef<HTMLSpanElement>(null)
    const [isCut, setIsCut] = useState(false)
    const [isOpen, setIsOpen] = useState(false)

    function open(event: MouseEvent<HTMLElement>): void {
        if (!event.currentTarget.closest("a")) {
            setIsOpen(true)
        }
    }

    return (
        <span ref={frame} className={`${styles.frame} ${isCut ? styles.cut : ""}`} onClick={open}>
            <img
                {...props}
                src={source}
                loading="lazy"
                onLoad={(event) => {
                    // Taller than its frame lets it be: the rest is hidden and can be asked for.
                    setIsCut(event.currentTarget.offsetHeight > (frame.current?.clientHeight ?? Infinity) + 1)
                }}
            />
            {isCut && <span className={styles.more}>Click to see the full image</span>}
            {isOpen && (
                <Lightbox label={props.alt || "Image"} onClose={() => setIsOpen(false)}>
                    <img
                        // A picture that was cut off in the text is a long one: it is shown at full width.
                        className={`${styles.fullImage} ${isCut ? styles.long : ""}`}
                        src={source}
                        alt={props.alt ?? ""}
                        onClick={(event) => event.currentTarget.closest("dialog")?.close()}
                    />
                </Lightbox>
            )}
        </span>
    )
}

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement>

/** A link as a pull request's text usually means it: one that opens in a tab of its own. */
function PlainLink(props: LinkProps) {
    return <a {...props} target="_blank" rel="noreferrer" />
}

/**
 * An address standing by itself that may be a video: a file dropped into the pull request, which GitHub writes
 * as its bare address and shows as a player. It is tried as a video. When it turns out to be something else, a
 * log or an archive, it is the link it was written as.
 */
function AttachedVideo(props: LinkProps) {
    const [isVideo, setIsVideo] = useState(true)

    return isVideo ? (
        <video
            className={styles.video}
            controls
            preload="metadata"
            src={mediaSource(props.href)}
            onError={() => setIsVideo(false)}
        />
    ) : (
        <PlainLink {...props} />
    )
}

/** Whether a link is drawn as a picture, as a recording's thumbnail is. */
function hasPicture(children: ReactNode): boolean {
    return Children.toArray(children).some(
        (child) => isValidElement<{ src?: unknown }>(child) && typeof child.props.src === "string",
    )
}

/**
 * A link to a Loom recording. The recording plays here, large over the dimmed page, and its player is only made
 * when it is asked for.
 *
 * - Drawn as a thumbnail, the link itself plays it. With Ctrl, Cmd or Shift, or the middle button, it goes out to
 *   Loom as any link would.
 * - Written as text, the link goes to Loom, and a Play button after it plays it here.
 */
function LoomLink(props: LinkProps & { recording: string }) {
    const { recording, ...link } = props
    const [isPlaying, setIsPlaying] = useState(false)

    const player = isPlaying && (
        <Lightbox label="Loom recording" onClose={() => setIsPlaying(false)}>
            <iframe
                className={styles.fullPlayer}
                src={`https://www.loom.com/embed/${recording}`}
                title="Loom recording"
                allow="fullscreen; picture-in-picture"
            />
        </Lightbox>
    )

    if (hasPicture(link.children)) {
        return (
            <>
                <a
                    {...link}
                    className={styles.thumbnail}
                    target="_blank"
                    rel="noreferrer"
                    title="Play it here. Ctrl+click opens it on Loom."
                    onClick={(event) => {
                        const isPlainClick = !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
                        if (event.button === 0 && isPlainClick) {
                            event.preventDefault()
                            setIsPlaying(true)
                        }
                    }}
                >
                    {link.children}
                    <span className={styles.playBadge} aria-hidden="true">
                        ▶
                    </span>
                </a>
                {player}
            </>
        )
    }

    return (
        <>
            <PlainLink {...link} />
            <button type="button" className={styles.play} onClick={() => setIsPlaying(true)}>
                ▶ Play here
            </button>
            {player}
        </>
    )
}

const VIDEO_FILE = /\.(mp4|mov|webm)(?:[?#].*)?$/i

/** A link from a pull request's text, drawn as what it leads to: a video, a Loom recording, or a plain link. */
export function TextLink(props: LinkProps) {
    const href = props.href ?? ""
    // Written as nothing but its own address, as GitHub writes a file that was dropped in.
    const isBareAddress = props.children === href
    const recording = loomRecordingOf(href)

    if (isBareAddress && (isGitHubAttachment(href) || VIDEO_FILE.test(href))) {
        return <AttachedVideo {...props} />
    }
    if (recording) {
        return <LoomLink {...props} recording={recording} />
    }

    return <PlainLink {...props} />
}
