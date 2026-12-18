/// <reference types="node" />
// Keeps a package's README true to its code (statewalker/statewalker-root#808). Each package's
// `tests/readme.test.ts` runs it:
//
//   - the README's `## Modules` section has one `### \`<module>\`` subsection per public module,
//     and lists, as bullets that start with backticked names (`- \`name\` — what it is`), exactly
//     the names that module exports: no name the module does not export, no export left out;
//   - every name a README code block imports from the package is one its entry point exports;
//   - each example file's `// #region readme` … `// #endregion` block is in the README verbatim,
//     so the README's example is code that compiles (the typecheck) and runs (the test).
//
// The exports are read from the entry points' source (`export { … } from "./<module>…"` and the
// entry's own `export class|function|interface|type|const …`), not from a compiler: an entry with
// `export *` is reported, so its names stay explicit.

import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

export interface ReadmeSpec {
  /** The package directory. */
  dir: string;
  /** The package's import specifier for each entry file (relative to `dir`), e.g.
   * `{ "@statewalker/webrun-views": "src/index.ts" }`. */
  entries: Readonly<Record<string, string>>;
  /** Files (relative to `dir`) whose `// #region readme` block the README shows verbatim. */
  examples?: readonly string[];
}

/** A public module: what it exports, and through which import specifier. */
export interface PublicModule {
  name: string;
  specifier: string;
  exports: string[];
}

const IDENT = /^[A-Za-z_$][\w$]*/;

/** The public modules of a package, from its entry points' source. */
export function publicModules(spec: ReadmeSpec): PublicModule[] {
  const modules = new Map<string, PublicModule>();
  const add = (name: string, specifier: string, names: string[]) => {
    const m = modules.get(name) ?? { name, specifier, exports: [] };
    modules.set(name, m);
    m.exports.push(...names.filter((n) => !m.exports.includes(n)));
  };
  for (const [specifier, entry] of Object.entries(spec.entries)) {
    const file = join(spec.dir, entry);
    const source = stripComments(readFileSync(file, "utf8"));
    const own = moduleName(relative(join(spec.dir, "src"), file));
    if (/^\s*export\s*\*/m.test(source))
      throw new Error(`${entry}: \`export *\` hides which names it exports; name them`);
    for (const [, list, from] of source.matchAll(
      /export\s*(?:type\s*)?\{([^}]*)\}\s*from\s*"([^"]+)"/g,
    ))
      add(
        moduleName(join(dirname(relative(join(spec.dir, "src"), file)), from as string)),
        specifier,
        names(list as string),
      );
    for (const [, name] of source.matchAll(
      /^export\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:class|function\*?|interface|type|const|let|enum)\s+([A-Za-z_$][\w$]*)/gm,
    ))
      add(own, specifier, [name as string]);
    for (const [, list] of source.matchAll(/export\s*(?:type\s*)?\{([^}]*)\}\s*;/g))
      add(own, specifier, names(list as string));
  }
  return [...modules.values()];
}

/** What is wrong with the README of a package; empty when it matches the code. */
export function readmeProblems(
  spec: ReadmeSpec,
  readme = readFileSync(join(spec.dir, "README.md"), "utf8"),
): string[] {
  const problems: string[] = [];
  const modules = publicModules(spec);
  const sections = moduleSections(readme);
  if (!sections) return ["README has no `## Modules` section"];

  for (const m of modules) {
    const listed = sections.get(m.name);
    if (!listed) {
      problems.push(`module \`${m.name}\` has no section \`### \`${m.name}\`\` under ## Modules`);
      continue;
    }
    for (const name of m.exports)
      if (!listed.includes(name))
        problems.push(`\`${name}\` (module \`${m.name}\`) is not listed in the README`);
  }
  for (const [section, listed] of sections) {
    const m = modules.find((x) => x.name === section);
    if (!m) {
      problems.push(`README section \`${section}\` names no public module`);
      continue;
    }
    for (const name of listed) {
      if (m.exports.includes(name)) continue;
      const elsewhere = modules.find((x) => x.exports.includes(name));
      problems.push(
        elsewhere
          ? `\`${name}\` is listed under \`${section}\` but is exported by \`${elsewhere.name}\``
          : `\`${name}\` is listed under \`${section}\` but the package does not export it`,
      );
    }
  }

  // Names the README's code blocks import from this package.
  const bySpecifier = new Map<string, string[]>();
  for (const m of modules)
    bySpecifier.set(m.specifier, [...(bySpecifier.get(m.specifier) ?? []), ...m.exports]);
  for (const [, code] of readme.matchAll(/```(?:ts|tsx|js)\n([\s\S]*?)```/g))
    for (const [, list, from] of (code as string).matchAll(
      /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*"([^"]+)"/g,
    )) {
      const exported = bySpecifier.get(from as string);
      if (!exported) continue;
      for (const name of names(list as string))
        if (!exported.includes(name))
          problems.push(
            `a README example imports \`${name}\` from "${from}", which does not export it`,
          );
    }

  for (const example of spec.examples ?? []) {
    const block = exampleBlock(readFileSync(join(spec.dir, example), "utf8"));
    if (block === undefined) problems.push(`${example} has no \`// #region readme\` block`);
    else if (!readme.includes(`\n${block}\`\`\``))
      problems.push(`README does not show the example of ${example} verbatim`);
  }
  return problems;
}

/** The names under each `### \`module\`` of `## Modules`; undefined when there is no such section. */
export function moduleSections(readme: string): Map<string, string[]> | undefined {
  const lines = readme.split("\n");
  const start = lines.findIndex((l) => /^##\s+Modules\s*$/.test(l));
  if (start < 0) return undefined;
  const sections = new Map<string, string[]>();
  let current: string[] | undefined;
  // A bullet wrapped over several lines is read as one line.
  const joined: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const last = joined.length - 1;
    if (/^\s+\S/.test(line) && joined[last]?.startsWith("- ")) joined[last] += ` ${line.trim()}`;
    else joined.push(line);
  }
  for (const line of joined) {
    if (/^#{1,2}\s/.test(line)) break;
    const heading = /^###\s+`([^`]+)`/.exec(line);
    if (heading) {
      current = [];
      sections.set(heading[1] as string, current);
      continue;
    }
    if (/^###\s/.test(line)) {
      current = undefined;
      continue;
    }
    const bullet = /^-\s+((?:`[^`]+`(?:,\s*)?)+)\s+—/.exec(line);
    if (bullet && current)
      for (const [, span] of (bullet[1] as string).matchAll(/`([^`]+)`/g)) {
        const name = IDENT.exec(span as string)?.[0];
        if (name && !current.includes(name)) current.push(name);
      }
  }
  return sections;
}

/** The `// #region readme` block of an example file, dedented; undefined when it has none. */
export function exampleBlock(source: string): string | undefined {
  const match = /^([ \t]*)\/\/ #region readme\n([\s\S]*?)^[ \t]*\/\/ #endregion/m.exec(source);
  if (!match) return undefined;
  const indent = (match[1] as string).length;
  return (match[2] as string)
    .split("\n")
    .map((l) => l.slice(Math.min(indent, l.length - l.trimStart().length)))
    .join("\n");
}

const names = (list: string) =>
  list
    .split(",")
    .map((s) => s.trim().replace(/^type\s+/, ""))
    .map(
      (s) =>
        s
          .split(/\s+as\s+/)
          .pop()
          ?.trim() ?? "",
    )
    .filter((s) => IDENT.test(s));

/** `a2ui/index.js` → `a2ui`; `registry.js` → `registry`; `declarative/index.ts` → `declarative`. */
const moduleName = (path: string) =>
  path
    .replace(/^\.\//, "")
    .replace(/\.(js|ts|tsx)$/, "")
    .replace(/\/index$/, "");

const stripComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
