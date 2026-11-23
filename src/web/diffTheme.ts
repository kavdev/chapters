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
`
