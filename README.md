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

## Where things are kept

`~/.local/share/chapters/` (or `$XDG_DATA_HOME/chapters`, or `$CHAPTERS_DATA_DIR`) holds the database.

## Develop

```sh
npm run typecheck
npm run format
npm run db:migrate  # after changing prisma/schema.prisma
```
