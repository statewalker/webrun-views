// The README's first example, compiled by the typecheck and run here (tests/readme.test.ts checks
// that the README shows the region verbatim).

// #region readme
import {
  ClientStub,
  defineViewType,
  serve,
  surfaceText,
  ui,
  ViewHub,
  ViewObject,
} from "@statewalker/webrun-views";
import { afterAll, expect, it } from "vitest";

// A view object: a field people type in, one only the app writes, and an action.
class Greeting extends ViewObject {
  override type = "Greeting";
  constructor(id: string) {
    super(id);
    this.addField("name", { type: "string", title: "Name" }, "");
    this.addField("greeting", { type: "string" }, "");
    this.addAction("greet", "Greet");
  }
}

// Its view type: how to create one, and the A2UI surface it is served as.
const GreetingType = defineViewType<Greeting>({
  type: "Greeting",
  create: (id) => new Greeting(id),
  a2ui: {
    fields: { "/name": "name", "/greeting": "greeting" }, // data path → field
    components: () => [
      ui.card("root", "body"),
      ui.column("body", ["name", "greet", "text"]),
      ui.textField("name", "/name", "Name", { type: "string" }),
      ...ui.button("greet", "Greet", "greet", { primary: true }),
      ui.text("text", { "@path": "/greeting" }),
    ],
  },
});

const hub = new ViewHub(
  { Greeting: GreetingType },
  { access: { canWrite: (by, _object, field) => by === "app" || field !== "greeting" } },
);
hub.handle("Greeting", "greet", ({ hub, object }) => {
  const value = `Hello, ${object.value("name")}!`;
  hub.write({ id: object.id, field: "greeting", value, by: "app" });
  return undefined; // or { refusal: "invalid", detail }
});
hub.publish(new Greeting("hello"));

const { port1, port2 } = new MessageChannel(); // or a Worker, or a wrapped WebSocket
serve(hub, port1); // the server stub, one per connection
const client = new ClientStub("cli-1").connect(port2); // says hello, then receives the surface
await client.write("hello", "/name", "Ada"); // { accepted: true, seq }
await client.run("hello", { name: "greet", context: {} }); // { accepted: true, seq }
console.log(surfaceText(client, "hello"));
// ┌─ hello
// │ Name: [Ada]
// │ [▶ Greet]
// │ Hello, Ada!
// └─
// #endregion

afterAll(() => {
  port1.close();
  port2.close();
});

it("runs the README example", () => {
  expect(surfaceText(client, "hello")).toBe(
    ["┌─ hello", "│ Name: [Ada]", "│ [▶ Greet]", "│ Hello, Ada!", "└─"].join("\n"),
  );
});
