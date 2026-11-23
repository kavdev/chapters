# Chapters

Commit-by-commit code review that runs on your own machine.

A review is the commits between a base and a head, and each commit is a chapter. Chapters reads git directly, so
it works on a local branch with no pull request, and it updates as the branch changes.

## Requirements

- Node 24.11 or newer
- git

## Set up

```sh
npm install
npx prisma generate
```

## How it works

- **Server** (`src/server`): runs git against the repository's git directory, keeps reviewed marks and settings in
  SQLite through Prisma, and watches the repository's refs.
- **Shared** (`src/shared`): the types and the review-state rules both sides use.

One decision shapes the rest:

- **Reviewed marks follow the diff, not the commit.** A mark is stored against a hash of the lines a file's diff
  adds and removes.

## Where things are kept

`~/.local/share/chapters/` (or `$XDG_DATA_HOME/chapters`, or `$CHAPTERS_DATA_DIR`) holds the database.

## Develop

```sh
npm run typecheck
npm test            # the rules a review depends on: diff keys, review states
npm run format
npm run db:migrate  # after changing prisma/schema.prisma
```
