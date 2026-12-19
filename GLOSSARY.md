# webrun-views

Terms of the views libraries. Ecosystem-wide terms live in statewalker-root's `GLOSSARY.md`.

## Views (`@statewalker/webrun-views`)

The UI layer every app shares, whatever it runs on: decided in statewalker-root's ADRs
`ui-objects-and-shared-views` and `a2ui-profile-the-one-wire`. It depends on no engine, platform or
renderer.

**View object**:
A reactive, serializable data object an app publishes to show data and take input: its fields, its
actions and an id and a version. Server-side only: subscribers never see it, only its surface.
_Avoid_: UI object (in code), model, form (for the object), observed object

**View type**:
The name of a kind of view object, declared as data with `defineViewType`: how to create the
object, and its A2UI form (the components it renders as, which data paths map to which fields,
which A2UI events run which actions).
_Avoid_: view class, component type, widget type

**Declarative view type**:
A view type described as plain data over a copy of the object's values (`ViewCopy`): the keys
subscribers write and the keys only the app writes, `load` from its params, its components, its
actions, what it watches and its autosave action (`@statewalker/webrun-views/declarative`). For
objects reloaded from a resource (an editor); `defineViewType` stays for objects with their own
state (a run, a request).
_Avoid_: view schema, view descriptor

**Field**:
A value of a view object that subscribers may write, with the JSON Schema of the values it accepts,
who may write it, and its policy.
_Avoid_: input, property (for a writable value)

**Field policy**:
How a field settles concurrent writes: **draft** (the last writer wins, nothing checked until a
submit), **versioned** (the first write against the version it saw wins), or **continuous** (one
atomic value such as a map's center and zoom, ordered by the hub, applied at once by its writer,
echoes ignored, remote updates held back during a gesture).
_Avoid_: merge mode, conflict strategy

**Action**:
A named act on a view object (a button, a menu item, a command) with a label, whether it is
enabled, and its status; running it is checked like a versioned write.
_Avoid_: intent, command (for a view object's act), handler

**Submit**:
An action marked `submit`: it runs only when every field's value fits the field's full schema
(required fields, ranges, lengths). Until then a draft is checked only loosely, as people type.
_Avoid_: save, commit (for the action)

**Draft**:
The values of a form's fields while people fill them in, shared by every subscriber and kept in the
snapshot.
_Avoid_: pending input, form state

**View hub**:
The authority over a set of published view objects (`ViewHub`): it publishes and removes them,
checks every write and action, orders them, broadcasts the result and sends a refusal only to its
writer.
_Avoid_: hub (alone: it is also httpeers' hub, root `GLOSSARY.md`), store, server, registry (for the
authority)

**Refusal**:
Why the view hub did not apply a write or run an action, sent only to its writer as the outcome's
code: `stale` (changed by someone else since the version its writer saw, in a versioned field, or
a base older than the change log with such a change since it), `invalid` (the value does not fit the field's schema), `not-writable` (no such field,
or one its writer may not write), `gone` (no such object, one its writer may not see, or no such action),
`disabled` (the action is not enabled) or `unhandled` (no handler runs the action).
_Avoid_: error, rejection (for the answer)

**Snapshot**:
A hub as one JSON string (`hub.serialize()`): its view objects with their drafts, its sequence and
its change log, under a format version. Restoring it rebuilds the objects with the app's view
types; subscribers reconnect as late subscribers.
_Avoid_: dump, backup, state file

**Change log**:
The hub's bounded record of its last changes (15 minutes or 1000 entries, whichever is reached
first), kept in the snapshot: who changed which object under which field policy, for the stale check, and each writer
session's last write id, for duplicate re-sends. A base older than the log is refused `stale` when
the object had a versioned change since it.
_Avoid_: history, journal, write-id map

**Stub**:
What carries a hub's view objects over a transport: the server stub (`serve`) serves them as A2UI
surfaces, the client stub (`ClientStub`) turns a subscriber's edits and actions into the profile's
writes.
_Avoid_: proxy, bridge, adapter (for the carrier)

**Subscriber**:
Anything showing a hub's view objects through the A2UI profile: a renderer, a CLI, an agent, an
inspector.
_Avoid_: client (alone), viewer, listener

**A2UI profile**:
The statewalker conventions on A2UI 1.0, the only wire between a hub and its subscribers: a `hello`
frame for identity and resume, writes as `setData` calls (`callAgentFunction`) answered by
`agentFunctionResponse`, `/meta/version` for versioned writes, field policies in the surface's
metadata, and custom catalog components. In these packages "profile" always means it
(`SurfaceProfile`, `ActionProfile`: the profile's content in a surface's or an action's metadata),
never a user's profile (root `GLOSSARY.md`).
_Avoid_: view protocol, client protocol (for the shared layer)

**Schema form**:
The inputs generated from a JSON Schema object's properties (`formFromSchema`), bound under a base
data path, with what each input holds (`inputSchema`) and the conversions of a value to and from it
(`toInput`, `fromInput`). The app places them in a surface of its own; the schema says what to ask,
not how the surface looks around it.
_Avoid_: auto form, generated surface (for the inputs alone), form (alone: a view type's A2UI form)

**Client function**:
A function of the A2UI profile that a renderer runs itself, on a Button's `functionCall`:
`openFile` (open a file a surface names by its URI) and `uploadFile` (stage picked files for a
draft). The bytes never travel in A2UI frames: the host moves them through the file functions it
gives the mirror.
_Avoid_: server function, agent function (for these)

## Renderer (`@statewalker/webrun-views-react`)

**Mirror**:
A subscriber's copy of a client stub's surfaces for a renderer (`SurfaceMirror`): it feeds them to
web_core, routes components' writes and actions back through the client stub, and reports their
outcomes and transfers.
_Avoid_: cache, store, replica (for the copy)

**Transfer**:
One file move of a client function, as the mirror shows it on its surface to this client only: an
open or an upload, running, done or failed.
_Avoid_: download, job (for a file move)
