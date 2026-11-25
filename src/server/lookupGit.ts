/**
 * The git commands Claude may run in a lookup, and the options each one takes. git takes a long option by any
 * start of its name that no other option shares, so `--no-inde` is `--no-index`, and a list of refused options
 * can always be got around. Only an option named here gets through, and only written out in full.
 *
 * An option is written here as it must be given:
 * - `--stat`: as it is, with no value.
 * - `--stat[=]`: as it is, or with a value after `=`.
 * - `--format=`: with a value after `=`.
 * - `-U#`: with a number joined to it, as in `-U5`. `-#` is a number alone, as in `-5`.
 * - `-S*`: with text joined to it, as in `-Sname`.
 *
 * An option in `takesNext` is followed by its value. git takes the next argument as that value whatever it is,
 * so it is not checked. `letters` are the one-letter options that git lets run together, as in `-in`.
 */
type CommandRules = { options: readonly string[]; takesNext?: readonly string[]; letters?: string }

const LIMITING = [
    "-#",
    "-n#",
    "--max-count=",
    "--skip=",
    "--since=",
    "--after=",
    "--until=",
    "--before=",
    "--author=",
    "--committer=",
    "--grep=",
    "--all-match",
    "--invert-grep",
    "-i",
    "--regexp-ignore-case",
    "-E",
    "--extended-regexp",
    "-F",
    "--fixed-strings",
    "-P",
    "--perl-regexp",
    "--merges",
    "--no-merges",
    "--min-parents=",
    "--max-parents=",
    "--first-parent",
    "--all",
    "--branches[=]",
    "--tags[=]",
    "--remotes[=]",
    "--not",
    "--ancestry-path[=]",
    "--simplify-by-decoration",
    "--full-history",
    "--left-right",
    "--left-only",
    "--right-only",
    "--cherry-pick",
    "--cherry-mark",
    "--cherry",
    "--boundary",
    "--topo-order",
    "--date-order",
    "--author-date-order",
    "--reverse",
    "--no-walk[=]",
]

const FORMATTING = [
    "--oneline",
    "--format=",
    "--pretty[=]",
    "--abbrev-commit",
    "--no-abbrev-commit",
    "--abbrev[=]",
    "--decorate[=]",
    "--no-decorate",
    "--source",
    "--date=",
    "--relative-date",
    "--parents",
    "--children",
    "--graph",
    "--use-mailmap",
]

const DIFFING = [
    "-p",
    "-u",
    "--patch",
    "-s",
    "--no-patch",
    "--raw",
    "--stat[=]",
    "--compact-summary",
    "--numstat",
    "--shortstat",
    "--dirstat[=]",
    "--summary",
    "--name-only",
    "--name-status",
    "--word-diff[=]",
    "--no-renames",
    "--find-renames[=]",
    "-M",
    "-M#",
    "--find-copies[=]",
    "-C",
    "-C#",
    "--find-copies-harder",
    "--diff-filter=",
    "-S*",
    "-G*",
    "--pickaxe-all",
    "--pickaxe-regex",
    "-R",
    "--relative[=]",
    "-a",
    "--text",
    "-b",
    "--ignore-space-change",
    "-w",
    "--ignore-all-space",
    "--ignore-blank-lines",
    "--ignore-space-at-eol",
    "--ignore-cr-at-eol",
    "-W",
    "--function-context",
    "-U",
    "-U#",
    "--unified=",
    "--inter-hunk-context=",
    "--minimal",
    "--patience",
    "--histogram",
    "--diff-algorithm=",
    "--full-index",
    "--no-prefix",
    "-m",
    "-c",
    "--cc",
    "--remerge-diff",
    "--diff-merges=",
    "--no-diff-merges",
    "-t",
    "--root",
    "--no-color",
]

const HISTORY: CommandRules = {
    options: [...LIMITING, ...FORMATTING, ...DIFFING, "--follow", "-L*"],
    takesNext: ["-n", "-L", "-S", "-G"],
}

const RULES: Record<string, CommandRules> = {
    log: HISTORY,
    show: HISTORY,
    diff: { options: [...DIFFING, "--cached", "--staged", "--merge-base"], takesNext: ["-S", "-G"] },
    "rev-list": {
        options: [...LIMITING, "--count", "--format=", "--oneline", "--abbrev-commit", "--abbrev[=]", "--parents"],
        takesNext: ["-n"],
    },
    // Here `-n` sorts by count and takes no value.
    shortlog: {
        options: [...LIMITING, "-s", "--summary", "-n", "--numbered", "-e", "--email", "-c", "--committer"],
        letters: "snec",
    },
    blame: {
        options: [
            "-b",
            "--root",
            "--show-stats",
            "-f",
            "--show-name",
            "-n",
            "--show-number",
            "-s",
            "-e",
            "--show-email",
            "-w",
            "-l",
            "-t",
            "-p",
            "--porcelain",
            "--line-porcelain",
            "-c",
            "--incremental",
            "--abbrev[=]",
            "-M",
            "-M#",
            "-C",
            "-C#",
            "-L*",
            "--date=",
            "--since=",
            "--first-parent",
            "--reverse",
            "--ignore-rev=",
        ],
        takesNext: ["-L"],
        letters: "bfnsewltpc",
    },
    grep: {
        options: [
            "-n",
            "--line-number",
            "--column",
            "-i",
            "--ignore-case",
            "-I",
            "-a",
            "--text",
            "-w",
            "--word-regexp",
            "-v",
            "--invert-match",
            "-h",
            "-H",
            "--full-name",
            "-E",
            "--extended-regexp",
            "-G",
            "--basic-regexp",
            "-F",
            "--fixed-strings",
            "-P",
            "--perl-regexp",
            "-l",
            "--files-with-matches",
            "--name-only",
            "-L",
            "--files-without-match",
            "-o",
            "--only-matching",
            "-c",
            "--count",
            "--heading",
            "--break",
            "-p",
            "--show-function",
            "-W",
            "--function-context",
            "--and",
            "--or",
            "--not",
            "--all-match",
            "-q",
            "--quiet",
            "-z",
            "--null",
            "-r",
            "--recursive",
            "--cached",
            "--max-depth=",
            "--max-count=",
            "-m#",
            "--threads=",
            "--context=",
            "--after-context=",
            "--before-context=",
            "-#",
            "-A#",
            "-B#",
            "-C#",
            "-e*",
        ],
        takesNext: ["-e", "-A", "-B", "-C", "-m"],
        letters: "nIiawvhHEGFPlLocpWqzr",
    },
    "ls-tree": {
        options: [
            "-r",
            "-t",
            "-d",
            "-l",
            "--long",
            "-z",
            "--name-only",
            "--name-status",
            "--object-only",
            "--full-name",
            "--full-tree",
            "--abbrev[=]",
            "--format=",
        ],
        letters: "rtdlz",
    },
    "cat-file": { options: ["-t", "-s", "-e", "-p"] },
    "merge-base": { options: ["--all", "-a", "--octopus", "--independent", "--is-ancestor", "--fork-point"] },
    "rev-parse": {
        options: [
            "--abbrev-ref[=]",
            "--short[=]",
            "--verify",
            "-q",
            "--quiet",
            "--symbolic",
            "--symbolic-full-name",
            "--all",
            "--branches[=]",
            "--tags[=]",
            "--remotes[=]",
        ],
    },
    describe: {
        options: [
            "--tags",
            "--all",
            "--always",
            "--long",
            "--abbrev=",
            "--contains",
            "--exact-match",
            "--first-parent",
            "--candidates=",
            "--match=",
            "--exclude=",
        ],
    },
    "name-rev": { options: ["--tags", "--name-only", "--no-undefined", "--always", "--refs=", "--exclude=", "--all"] },
}

/**
 * What git is told before the options Claude gives: a diff never runs a program the user's config names for
 * one, and the history never runs one to check a signature.
 */
const SAFE_DEFAULTS: Record<string, readonly string[]> = {
    log: ["--no-ext-diff", "--no-textconv", "--no-show-signature"],
    show: ["--no-ext-diff", "--no-textconv", "--no-show-signature"],
    diff: ["--no-ext-diff", "--no-textconv"],
    grep: ["--no-textconv"],
}

export const LOOKUP_GIT_COMMANDS = Object.keys(RULES)

function patternOf(spelling: string): RegExp {
    const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

    if (spelling.endsWith("[=]")) {
        return new RegExp(`^${escape(spelling.slice(0, -3))}(=.*)?$`, "s")
    }
    if (spelling.endsWith("=")) {
        return new RegExp(`^${escape(spelling)}.*$`, "s")
    }
    if (spelling.endsWith("#")) {
        return new RegExp(`^${escape(spelling.slice(0, -1))}\\d+$`)
    }
    if (spelling.endsWith("*")) {
        return new RegExp(`^${escape(spelling.slice(0, -1))}.+$`, "s")
    }

    return new RegExp(`^${escape(spelling)}$`)
}

const PATTERNS = new Map(Object.entries(RULES).map(([command, rules]) => [command, rules.options.map(patternOf)]))

/**
 * A path outside the repository. Git refuses one, except that git diff given two of them compares them as files
 * on disk. The checkout git is given is an empty folder, so a path that starts at the root or the home folder, or
 * goes up with `..`, is outside it. A range such as `main..feature` has no `..` between slashes.
 */
const OUTSIDE_PATH = /^[/~]|(^|\/)\.\.(\/|$)/

/**
 * Why git can't be run with these arguments in a lookup, or null when it can. Everything after `--` is a path,
 * and anything that doesn't start with `-` is a revision, a path or a pattern, none of which git reads as an option.
 * No path may be outside the repository. Grep's are left to git, since its pattern, such as `/api/users`, comes
 * among them.
 */
export function refusalOfGit(command: string, args: readonly string[]): string | null {
    const rules = RULES[command]
    const patterns = PATTERNS.get(command)
    if (!rules || !patterns) {
        return `Only these git commands can be run here: ${LOOKUP_GIT_COMMANDS.join(", ")}.`
    }

    let isPath = false
    for (let position = 0; position < args.length; position += 1) {
        const argument = args[position] ?? ""
        if (argument === "--" && !isPath) {
            isPath = true
            continue
        }
        if (isPath || !argument.startsWith("-")) {
            if (command !== "grep" && OUTSIDE_PATH.test(argument)) {
                return `${argument} is outside the repository. Name a path from the repository's top folder.`
            }
            continue
        }
        if (rules.takesNext?.includes(argument)) {
            position += 1
            continue
        }

        const isNamed = patterns.some((pattern) => pattern.test(argument))
        const letters = argument.slice(1)
        const isRunTogether =
            rules.letters !== undefined &&
            /^[A-Za-z]+$/.test(letters) &&
            [...letters].every((letter) => rules.letters?.includes(letter))
        if (!isNamed && !isRunTogether) {
            return `git ${command} can't take ${argument} here. It takes ${rules.options.join(" ")}, with a long option's value after "=".`
        }
    }

    return null
}

/** The arguments git is run with for a lookup that was let through. */
export function argumentsForGit(command: string, args: readonly string[]): string[] {
    return ["--no-pager", command, ...(SAFE_DEFAULTS[command] ?? []), ...args]
}
