/**
 * Copies a text to the clipboard and says whether it worked. It uses the older selection-based copy, which works
 * whether or not the page is in a secure context, and says at once whether the copy was made.
 */
export function copyText(text: string): boolean {
    const field = document.createElement("textarea")
    field.value = text
    // Inside an open dialog, only what is in the dialog can take the selection.
    const host = document.querySelector("dialog[open]") ?? document.body
    host.append(field)
    field.select()
    const copied = document.execCommand("copy")
    field.remove()

    return copied
}
