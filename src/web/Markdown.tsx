import type { ReactNode } from "react"

import { parseMarkdown, type Inline } from "./parseMarkdown"
import styles from "./Markdown.module.css"

function renderInline(parts: Inline[]): ReactNode {
    return parts.map((part, position) => {
        switch (part.kind) {
            case "code":
                return <code key={position}>{part.text}</code>
            case "bold":
                return <strong key={position}>{renderInline(part.children)}</strong>
            case "italic":
                return <em key={position}>{renderInline(part.children)}</em>
            default:
                return part.text
        }
    })
}

/** Text from a guide, drawn with the little Markdown a guide may use. See `parseMarkdown` for what that is. */
export function Markdown(props: { text: string; className?: string }) {
    return (
        <div className={`${styles.markdown} ${props.className ?? ""}`}>
            {parseMarkdown(props.text).map((block, position) => {
                if (block.kind === "paragraph") {
                    return <p key={position}>{renderInline(block.children)}</p>
                }

                const List = block.isOrdered ? "ol" : "ul"

                return (
                    <List key={position}>
                        {block.items.map((item, itemPosition) => (
                            <li key={itemPosition}>{renderInline(item)}</li>
                        ))}
                    </List>
                )
            })}
        </div>
    )
}
