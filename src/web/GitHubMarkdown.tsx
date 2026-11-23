import { useMemo } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import rehypeRaw from "rehype-raw"
import rehypeSanitize from "rehype-sanitize"
import remarkGfm from "remark-gfm"

import styles from "./GitHubMarkdown.module.css"
import { TextImage, TextLink } from "./TextMedia"

/**
 * Text written on GitHub: a pull request's description or a comment on it. It is GitHub's Markdown, tables and
 * task lists included, with the HTML GitHub allows in it, such as a `<details>` block. Its pictures, videos and
 * Loom recordings are drawn by `TextMedia`.
 *
 * Anyone who can comment on the pull request writes this text, and this page can reach a server that acts as the
 * reader. So the HTML is cut down to GitHub's own safe list before it is drawn: no scripts, no event handlers.
 */
export function GitHubMarkdown(props: { text: string }) {
    // The link component is made once. Made anew on each draw, it would be a different component every time, and
    // every link would be thrown away and rebuilt, in the middle of a click on it if the page drew just then.
    const components = useMemo(
        (): Components => ({
            a: ({ node: _node, ...link }) => <TextLink {...link} />,
            img: ({ node: _node, ...image }) => <TextImage {...image} />,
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
