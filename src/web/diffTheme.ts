/** The syntax colors of every diff and file viewer: VS Code's Light+ and Dark+, picked by the system's theme. */
export const DIFF_THEMES = { light: "light-plus", dark: "dark-plus" } as const

/**
 * Styles added inside every diff. The diff library draws in a shadow root, which the page's own stylesheets
 * don't reach, so this is handed to it as an option.
 *
 * It quiets the bars that stand for unmodified lines between two changed parts. They are rarely used, and as the
 * library draws them, a band of gray across the diff, they are the loudest thing in it. Here a bar is nearly the
 * diff's own background with fainter words, and the words come forward while the pointer is on them. Its size
 * is left alone.
 *
 * The bar is several elements side by side, one per column of the diff, so it is not lit up as a whole on hover:
 * only the piece under the pointer would change.
 *
 * The diff also takes the page's surface instead of the VS Code theme's own gray, so it sits in its card, and the
 * page's green and red for what it adds and removes. The library sets the theme's colors on the host in an earlier
 * layer, so these win without !important. The page's tokens reach in because custom properties are inherited
 * through the shadow root. `--diff-surface` lets a dialog that shows a diff on its own background say so.
 *
 * The library tints a changed line by mixing that green or red into the line's background, by the share its
 * `--mix-light` and `--mix-dark` leave over: 12% and 20% as it ships, which in the dark theme is a heavy band. Here
 * the line gets 10% and 14%, and the line number beside it a little more, so the change still reads at its edge.
 */
export const DIFF_STYLES = `
    :host {
        --diffs-dark-bg: var(--diff-surface, var(--raised));
        --diffs-light-bg: var(--diff-surface, var(--raised));
        --diffs-addition-color-override: var(--diff-added);
        --diffs-deletion-color-override: var(--diff-removed);
        --diffs-bg-addition-emphasis-override: color-mix(in srgb, var(--diff-added) 30%, transparent);
        --diffs-bg-deletion-emphasis-override: color-mix(in srgb, var(--diff-removed) 28%, transparent);
        --diffs-fg-number-override: var(--faint);
    }
    [data-line],
    [data-no-newline] {
        --mix-light: 90%;
        --mix-dark: 86%;
    }
    [data-gutter-buffer],
    [data-column-number] {
        --mix-light: 86%;
        --mix-dark: 80%;
    }
    [data-separator] {
        --diffs-bg-separator: light-dark(
            color-mix(in lab, var(--diffs-bg) 98.5%, var(--diffs-mixer)),
            color-mix(in lab, var(--diffs-bg) 95%, var(--diffs-mixer))
        );
    }
    [data-separator-content],
    [data-expand-button] {
        color: color-mix(in lab, var(--diffs-fg-number) 55%, var(--diffs-bg));
    }
    [data-separator-content]:hover,
    [data-expand-button]:hover {
        color: var(--diffs-fg-number);
    }
    /*
     * In two columns the library lights a picked row in both. A note is on one side: the line the commit
     * removes, or the one it adds. So the column the note is not in keeps its own colors. The page says which
     * side is lit with a property on the diff, which this asks its container for.
     */
    @container style(--chapters-lit-side: additions) {
        [data-deletions] [data-selected-line] {
            --mix-selection-light: 100%;
            --mix-selection-dark: 100%;
            cursor: inherit;
        }
        [data-deletions] [data-selected-line]:where([data-column-number]) {
            color: var(--diffs-fg-number);
        }
        [data-deletions] [data-selected-line]:where([data-column-number])::before,
        [data-deletions] [data-selected-line]:where([data-column-number])::after {
            content: none;
        }
    }
    @container style(--chapters-lit-side: deletions) {
        [data-additions] [data-selected-line] {
            --mix-selection-light: 100%;
            --mix-selection-dark: 100%;
            cursor: inherit;
        }
        [data-additions] [data-selected-line]:where([data-column-number]) {
            color: var(--diffs-fg-number);
        }
        [data-additions] [data-selected-line]:where([data-column-number])::before,
        [data-additions] [data-selected-line]:where([data-column-number])::after {
            content: none;
        }
    }
    /*
     * While Alt is held, a line picked with the keyboard says why GitHub takes no comment on it, when it takes
     * none. The page gives the reason as a property on the diff, and holds none for a line that takes one.
     */
    :host-context(html[data-github-key])
        :is([data-selected-line="single"], [data-selected-line="first"]):where([data-column-number])::after {
        content: var(--chapters-no-comment);
        position: absolute;
        top: -3px;
        left: calc(100% + 26px);
        z-index: 6;
        width: max-content;
        max-width: 420px;
        padding: 2px 8px;
        border: 1px solid var(--border);
        border-radius: var(--radius);
        background: var(--overlay);
        box-shadow: var(--shadow-low);
        color: var(--text);
        font: var(--weight-normal) 12px/1.5 var(--font-sans);
        white-space: normal;
        text-align: left;
        pointer-events: none;
    }
    /* In two columns only the column the line is picked in says it. */
    @container style(--chapters-lit-side: additions) {
        :host-context(html[data-github-key]) [data-deletions] [data-selected-line]:where([data-column-number])::after {
            content: none;
        }
    }
    @container style(--chapters-lit-side: deletions) {
        :host-context(html[data-github-key]) [data-additions] [data-selected-line]:where([data-column-number])::after {
            content: none;
        }
    }
    /* A line picked with the keyboard is brought into view clear of the bars that stay at the top. */
    [data-selected-line] {
        scroll-margin: 96px 0 48px;
    }
    /*
     * The lines picked for a note. Either end of the range can be dragged to move it, which a grip at the left
     * of the first and the last line number says.
     */
    [data-selected-line="first"]:where([data-column-number]),
    [data-selected-line="last"]:where([data-column-number]) {
        cursor: ns-resize;
    }
    [data-selected-line="first"]:where([data-column-number])::before,
    [data-selected-line="last"]:where([data-column-number])::before {
        content: "";
        position: absolute;
        left: 3px;
        top: 4px;
        width: 4px;
        height: calc(100% - 8px);
        border-radius: 2px;
        background: var(--diffs-selection-base);
    }
`
