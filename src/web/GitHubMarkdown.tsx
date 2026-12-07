import { useMemo, useRef, type ReactNode } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import rehypeRaw from "rehype-raw"
import rehypeSanitize from "rehype-sanitize"
import remarkGfm from "remark-gfm"

import { CodeBlock } from "./CodeBlock"
import { fencedCode } from "./fencedCode"
import styles from "./GitHubMarkdown.module.css"
import { TextImage, TextLink } from "./TextMedia"

/**
 * Text written on GitHub: a pull request's description or a comment on it. It is GitHub's Markdown, tables and
 * task lists included, with the HTML GitHub allows in it, such as a `<details>` block. Its pictures, videos and
 * Loom recordings are drawn by `TextMedia`, and code set off by a fence by `CodeBlock`, in the diffs' colors.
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
            pre: ({ node, ...pre }) => {
                const fence = fencedCode(node)

                return fence ? <CodeBlock code={fence.code} language={fence.language} /> : <pre {...pre} />
            },
        }),
        [],
    )

    return (
        <div className={styles.markdown}>
            <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                rehypePlugins={[rehypeRaw, rehypeSanitize]}
                components={components}
            >
                {props.text}
            </ReactMarkdown>
        </div>
    )
}
