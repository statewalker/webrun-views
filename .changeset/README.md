# Changesets

A changeset records a package release: which packages, which bump, and the changelog text.

- `pnpm changeset` writes one; commit it with the change it describes. It decides the bump and the
  changelog text of the next release.
- Without one, the release planner writes a patch changeset for every package whose published
  contents changed since npm's `latest` (a minor, on 0.x, when a dependency moved to another
  breaking line).
- Releases are made by CI: it applies the pending changesets (versions, `CHANGELOG.md`) in a
  "version packages" pull request, and merging that pull request publishes the packages to npm.
  Never publish by hand.
