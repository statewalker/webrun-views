# webrun-views

View objects an app publishes, served to every subscriber (a renderer, a CLI, an agent) as A2UI
surfaces through the statewalker A2UI profile, and a React renderer of those surfaces. Decided in
statewalker-root's ADRs `ui-objects-and-shared-views` and `a2ui-profile-the-one-wire`; the terms are
in [GLOSSARY.md](GLOSSARY.md).

| Package                                           | What it does                                                                                                                                                                                       | npm                                                                                              |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [webrun-views](packages/webrun-views)             | View objects and view types, the view hub (writes, actions, access, snapshots), the server and client stubs over a message port, and the A2UI profile's builders. No engine, platform or renderer. | [@statewalker/webrun-views](https://www.npmjs.com/package/@statewalker/webrun-views)             |
| [webrun-views-react](packages/webrun-views-react) | A React renderer of a client stub's surfaces on `@a2ui/web_core` 1.0, with a component registry apps extend.                                                                                       | [@statewalker/webrun-views-react](https://www.npmjs.com/package/@statewalker/webrun-views-react) |

The packages moved here from statewalker-shared, where they were `@statewalker/shared-views` and
`@statewalker/shared-views-react` (statewalker/statewalker-root#759).

## Develop

Node 24 and pnpm 10.

```sh
pnpm install
pnpm build
pnpm test
pnpm typecheck
pnpm lint:check
```

The stack: TypeScript, tsdown (Rolldown) for builds, Vitest for tests (happy-dom for the React
renderer), Biome for lint and format, changesets for releases. Releases go only through CI
(`.github/workflows/ci.yml`): a changeset opens a "version packages" pull request, and merging it
publishes.

## License

MIT
