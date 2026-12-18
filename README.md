# webrun-views

View objects an app publishes, served as A2UI surfaces to every subscriber (a React renderer, a CLI, an agent) through the statewalker A2UI profile, and a React renderer of those surfaces: use it when people and agents share one UI, whatever draws it.

An app publishes view objects on a view hub; the hub checks, orders and broadcasts every write
and action, and each subscriber sees an object only as its surface. Decided in statewalker-root's
ADRs `ui-objects-and-shared-views` and `a2ui-profile-the-one-wire`; the terms are in
[GLOSSARY.md](GLOSSARY.md). Used by statewalker-platform (`core.a2ui` and the platform prototype)
and statewalker-fsm.

| Import                                                                                   | What it is                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@statewalker/webrun-views`](packages/webrun-views)                                     | View objects and view types (`defineViewType`), the view hub (writes, actions, access, snapshots), the server and client stubs over a message port with their frame codec, the A2UI profile's component builders (`ui`), schema forms, the DOM-free surface tree and text rendering, and the continuous binding. No engine, platform or renderer. |
| [`@statewalker/webrun-views/declarative`](packages/webrun-views#two-styles-of-view-type) | Declarative view types: a view type as plain data over a copy of the object's values, for objects reloaded from a resource (an editor), run on a view hub.                                                                                                                                                                                        |
| [`@statewalker/webrun-views-react`](packages/webrun-views-react)                         | A React renderer of a client stub's surfaces on `@a2ui/web_core` 1.0, drawn with shadcn/ui, with a component registry apps extend and the profile's file functions.                                                                                                                                                                               |

Both packages are on npm:
[@statewalker/webrun-views](https://www.npmjs.com/package/@statewalker/webrun-views),
[@statewalker/webrun-views-react](https://www.npmjs.com/package/@statewalker/webrun-views-react).
Each package's README starts with an example the tests compile and run, and ends with its modules
and every name they export; `tests/readme.test.ts` in each package (on `scripts/readme-check.ts`)
fails when a README and the code differ.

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
