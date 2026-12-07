import { getHighlighterIfLoaded, getSharedHighlighter, type ThemedToken } from "@pierre/diffs"
import { Fragment, useEffect, useMemo, useState, type CSSProperties } from "react"

import styles from "./CodeBlock.module.css"
import { DIFF_THEMES } from "./diffTheme"

/** Longer code is drawn plain: its colors are worked out on the page's own thread, which has to stay free. */
const MAX_COLORED_LENGTH = 20_000

/**
 * The colors of a piece of code, line by line, from the highlighter the diffs share. Null while that highlighter
 * has not loaded the language, and when it cannot color the code.
 */
function colorsOf(code: string, language: string): ThemedToken[][] | null {
    const highlighter = getHighlighterIfLoaded({ theme: DIFF_THEMES, lang: language })
    if (!highlighter) {
        return null
    }

    try {
        return highlighter.codeToTokens(code, {
            lang: language,
            themes: DIFF_THEMES,
            // Each token gets its color in both themes as properties, and the stylesheet picks the one in use.
            defaultColor: false,
            cssVariablePrefix: "--code-",
        }).tokens
    } catch {
        return null
    }
}

/**
 * Code set off by a fence, in the colors of the diffs beside it: VS Code's Light+ and Dark+. The fence names the
 * language. Code in a language the highlighter does not have, or in none, is drawn plain, and so is any code
 * until its colors are worked out.
 *
 * It draws a bare `<pre>`. The box around the code is the surrounding text's, which gives it to every `<pre>`.
 */
export function CodeBlock(props: { code: string; language: string | null }) {
    const { code } = props
    const language = code.length > MAX_COLORED_LENGTH ? null : props.language
    // Counts the times the highlighter finished loading for this block. After each, the colors are read again.
    const [loadCount, setLoadCount] = useState(0)
    // Read while drawing when the language is already loaded, so code that comes back on screen is never plain.
    const lines = useMemo(() => (language === null ? null : colorsOf(code, language)), [code, language, loadCount])

    useEffect(() => {
        if (language === null || lines !== null) {
            return
        }

        let isCancelled = false
        getSharedHighlighter({ themes: Object.values(DIFF_THEMES), langs: [language] })
            .then(() => {
                if (!isCancelled) {
                    setLoadCount((count) => count + 1)
                }
            })
            // The highlighter does not have this language, so the code stays plain.
            .catch(() => undefined)

        return () => {
            isCancelled = true
        }
    }, [language, lines])

    return (
        <pre>
            <code className={styles.code}>
                {lines === null
                    ? code
                    : lines.map((line, position) => (
                          // The lines of a piece of code keep their order, so their position tells them apart.
                          <Fragment key={position}>
                              {position > 0 && "\n"}
                              {line.map((token) => (
                                  <span key={token.offset} style={token.htmlStyle as CSSProperties}>
                                      {token.content}
                                  </span>
                              ))}
                          </Fragment>
                      ))}
            </code>
        </pre>
    )
}
