// Test fixture: a view with a file to open and a files draft to upload to, through the profile's
// client functions openFile and uploadFile (buttons whose action is a function call).

import { bind, defineViewType, ui, ViewHub, ViewObject } from "@statewalker/webrun-views";

export class Attachments extends ViewObject {
  override type = "Attachments";

  constructor(id: string) {
    super(id);
    this.addField("files", { title: "Files", type: "array" }, [], "draft");
    this.data = { file: { uri: "run:root/data/report.txt" } };
  }
}

const callButton = (id: string, label: string, call: string, args: Record<string, unknown>) => [
  { id, component: "Button", child: `${id}Label`, action: { functionCall: { call, args } } },
  ui.text(`${id}Label`, label),
];

export const AttachmentsType = defineViewType<Attachments>({
  type: "Attachments",
  create: (id) => new Attachments(id),
  a2ui: {
    fields: { "/files": "files" },
    data: (a) => ({ file: a.data.file }),
    components: () => [
      ui.card("root", "body"),
      ui.column("body", ["open", "upload"]),
      ...callButton("open", "Open report", "openFile", { uri: bind("/file/uri") }),
      ...callButton("upload", "Upload files", "uploadFile", {
        field: "/files",
        maxFiles: 2,
        maxSize: 100,
        accept: ["text/plain", ".md"],
      }),
    ],
  },
});

export const attachmentsHub = () => new ViewHub({ Attachments: AttachmentsType });
