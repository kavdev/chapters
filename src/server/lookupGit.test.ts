import { describe, expect, it } from "vitest"

import { refusalOfGit } from "./lookupGit"

describe("refusalOfGit", () => {
    it("refuses an option that isn't named, however it is shortened or run together", () => {
        expect(refusalOfGit("grep", ["--no-inde", "--open-files=touch x", "-e", ""])).toMatch(/--no-inde/)
        expect(refusalOfGit("grep", ["-iOtouch x", "-e", "x"])).toMatch(/-iOtouch/)
        expect(refusalOfGit("diff", ["--outp=/tmp/file", "HEAD~1", "HEAD"])).toMatch(/--outp/)
        expect(refusalOfGit("blame", ["--contents", "/etc/hostname", "HEAD"])).toMatch(/--contents/)
        expect(refusalOfGit("config", ["--list"])).toMatch(/Only these git commands/)
    })

    it("lets through the options it names, letters run together, and anything after --", () => {
        expect(refusalOfGit("log", ["-5", "--format=%h %s", "--", "--output=file"])).toBeNull()
        expect(refusalOfGit("log", ["-n", "3", "-S", "name", "--stat"])).toBeNull()
        expect(refusalOfGit("grep", ["-in", "-C2", "pattern", "HEAD"])).toBeNull()
        expect(refusalOfGit("shortlog", ["-sne", "HEAD"])).toBeNull()
    })

    it("refuses a path outside the repository, which git diff would read from disk", () => {
        expect(refusalOfGit("diff", ["-G^ghp_", "/home/user/.config/gh/hosts.yml", "/dev/null"])).toMatch(/outside/)
        expect(refusalOfGit("diff", ["--", "src/../../secret", "/dev/null"])).toMatch(/outside/)
        expect(refusalOfGit("log", ["main..feature", "--", "src/dates.py"])).toBeNull()
        expect(refusalOfGit("grep", ["-n", "/api/users", "HEAD"])).toBeNull()
    })

    it("takes the argument after an option that needs a value as that value, as git does", () => {
        expect(refusalOfGit("grep", ["-e", "--open-files-in-pager", "HEAD"])).toBeNull()
        // In shortlog, -n takes no value, so what follows it is checked.
        expect(refusalOfGit("shortlog", ["-n", "--output=file"])).toMatch(/--output/)
    })
})
