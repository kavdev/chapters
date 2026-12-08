import { useMemo, useRef, type ReactNode } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import rehypeRaw from "rehype-raw"
import rehypeSanitize from "rehype-sanitize"
import remarkBreaks from "remark-breaks"
import remarkGfm from "remark-gfm"

import styles from "./GitHubMarkdown.module.css"
import { endQuotes } from "./quotes"
import { TextImage, TextLink } from "./TextMedia"

const GITHUB_PLUGINS = [remarkGfm]
const TYPED_PLUGINS = [remarkGfm, remarkBreaks]

/**
 * Text written on GitHub: a pull request's description or a comment on it. It is GitHub's Markdown, tables and
 * task lists included, with the HTML GitHub allows in it, such as a `<details>` block. Its pictures, videos and
 * Loom recordings are drawn by `TextMedia`.
 *
 * Anyone who can comment on the pull request writes this text, and this page can reach a server that acts as the
 * reader. So the HTML is cut down to GitHub's own safe list before it is drawn: no scripts, no event handlers.
 */
export function GitHubMarkdown(props: {
    text: string
    /**
     * Draws a link in a way of the caller's own, such as a button for a link that stays inside the page. A link it
     * returns nothing for is drawn as usual, opening in a new tab.
     */
    renderLink?: (href: string, children: ReactNode) => ReactNode | undefined
    /**
     * The reader's own words, typed in this page: a note, a reply under one, or a question to Claude. Each line
     * break is kept as it was typed, and a quote ends at the first line that does not start with `>`.
     */
    isTyped?: boolean
}) {
    // The link component is made once. Made anew on each draw, it would be a different component every time, and
    // every link would be thrown away and rebuilt, in the middle of a click on it if the page drew just then.
    const renderLink = useRef(props.renderLink)
    renderLink.current = props.renderLink
    const components = useMemo(
        (): Components => ({
            a: ({ node: _node, ...link }) =>
                renderLink.current?.(link.href ?? "", link.children) ?? <TextLink {...link} />,
            img: ({ node: _node, ...image }) => <TextImage {...image} />,
        }),
        [],
    )

    return (
        <div className={styles.markdown}>
            <ReactMarkdown
                remarkPlugins={props.isTyped ? TYPED_PLUGINS : GITHUB_PLUGINS}
                rehypePlugins={[rehypeRaw, rehypeSanitize]}
                components={components}
            >
                {props.isTyped ? endQuotes(props.text) : props.text}
            </ReactMarkdown>
        </div>
    )
}
