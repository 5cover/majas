# majas

> _Markdown and JSON Are Similar._\
> All data is hierarchical if you look at it long enough.

**majas** is a format-agnostic structured data converter. It lets you translate between hierarchical formats like Markdown, JSON, and directory trees: not by trying to preserve syntax, but by capturing the **underlying shape**.

Whether you're trying to break up a massive Markdown doc, reverse-engineer a messy JSON export, or treat your filesystem like a structured document: **majas** gives you tools to traverse, transform, and rematerialize **hierarchical data**.

## Philosophy

- **Structure > Syntax**  
  Markdown, JSON, XML, folders: all express _trees_. majas extracts the hierarchy and leaves the quirks behind.

- **Not lossless, not perfect, not magic**  
  majas makes **opinionated conversions**, focused on exploration and manipulation, not round-trip fidelity.

- **One simple internal model**  
  All formats are parsed into a common **IR (intermediate representation)**: a minimal tree of nodes with optional titles, contents, and children.

- **CLI-first, API-ready**  
  The core logic is a clean TypeScript library. The CLI is just a friendly wrapper.

## Installation

```sh
npm install -g majas
# or just use via npx
npx majas ...
```

## Usage

<code>majas [-i] [-4 _from_] [-2 _to_] [-o _output_] [-i_option_...] [-o_option_] [FILE]</code>

If no input file is provided, data is read from **stdin**.

Output is always written to **stdout** unless `--out` is specified.

## Options

| Flag              | Alias | Description                                                                                                             |
| ----------------- | ----- | ----------------------------------------------------------------------------------------------------------------------- |
| `--from <format>` | `-4`  | Source format. **Optional** if file extension is unambiguous.                                                           |
| `--to <format>`   | `-2`  | Target format. If absent, Majas simply outputs the resolved input format and no conversion is performed.                |
| `--in-* <value>`  | `-i*` | Format-specific input options (e.g. `--in-indent 4`, `--in-encoding ascii`)                                             |
| `--out-* <value>` | `-o*` | Format-specific output options                                                                                          |
| `--out <file>`    | `-o`  | Output file (defaults to stdout)                                                                                        |
| `--no-newline`    | `-n`  | Do not add a trailing newline to output; existing newlines are preserved.                                               |
| `--help [FORMAT]` | `-h`  | Print usage help (including list of supported formats). If format is specified: explain format, print available options |
| `--infer`         | `-i`  | Infer input format from file extension; treat `--from` as a fallback on ambiguous input                                 |
| `--check`         |       | Validate the input without converting it. Cannot be combined with `--to` or `--out`; prints nothing on success.         |
| `--version`       | `-V`  | Show program version.                                                                                                   |
| `--help`          |       | Show help.                                                                                                              |

Format options are read according to their type: boolean options are flags that take no value, list options such as `--in-include` can be repeated, and text options keep their value as written, even when it looks like a number.

Failures are reported on stderr with a nonzero exit status, and never produce a partial successful output.

## Examples

### Convert a Markdown doc into a directory of smaller .md files

```sh
majas notes.md --from md --to fs
```

### Flatten a deeply nested JSON structure into Markdown

```sh
majas data.json --from json --to md
```

### Turn a folder of text files into a single Markdown document

```sh
majas ./docs --from fs --in-document --in-content --to md
```

### Convert from file (format inferred)

```sh
majas -2 json mydoc.md > output.json
```

### Convert from stdin (must specify `--from`)

```sh
majas -4 xml -2 markdown < input.xml
```

### With format-specific options

```sh
majas -4 json -2 markdown --out-table-style compact input.json
```

### Retrieve the inferred format of a file

```sh
$ majas --infer input.xml
XML
```

## Publishing source code as a book

majas can turn a working tree into a book you can read away from the editor, in an order you choose, without moving or renaming any file. An edition is a small YAML _composition_ committed beside the project; publishing reads the actual text from the working tree and emits a standalone [Typst](https://typst.app) program that you compile separately.

The repository's own [`majas.book.yaml`](majas.book.yaml) is a complete example: `pnpm run book` publishes this codebase.

### 1. Bootstrap a skeleton

```sh
majas . -4 fs --in-include '**/*.py' --in-exclude '**/migrations/**' -2 comp -o book.yaml
```

By default, filesystem input lists paths without reading file contents. Inside a Git working tree, ignored untracked files are omitted. The skeleton records the root, the patterns and every selected file in sorted order:

```yaml
include:
  - '**/*.py'
exclude:
  - '**/migrations/**'
contents:
  guestbook:
    accounts:
      models.py:
      permissions.py:
      tests:
        test_models.py:
        test_permissions.py:
      views.py:
  manage.py:
```

majas refuses to write the skeleton where the same discovery would select it.

### 2. Edit the edition

Reorder siblings, give a level a display title, insert editorial groupings with `path: null`, place tests beside the behavior they check, and turn on validation policies:

```yaml
title: Guestbook
authors: [Guestbook maintainers]
style:
  exhaustive: true
include:
  - '**/*.py'
exclude:
  - '**/migrations/**'
presentation:
  lineNumbers: true
navigation:
  toc: true
  tocDepth: 3
contents:
  README.md:
  guestbook:
    '': { title: Application }
    accounts:
      Identity:
        '': { path: null }
        models.py:
        tests:
          test_models.py:
      Access:
        '': { path: null }
        permissions.py:
        tests:
          test_permissions.py:
      views.py:
  manage.py:
```

`README.md` is an explicit extra: it is outside the coverage patterns but may still be selected. See the [composition reference](doc/composition.md) for every field.

### 3. Check, publish and compile

```sh
majas book.yaml -4 comp --check
majas book.yaml -4 comp -2 typ --out-preamble book -o book.typ
typst compile book.typ
```

With `exhaustive: true`, adding `guestbook/accounts/recovery.py` makes the next check fail and name it; majas never places it for you:

```text
book.yaml: incomplete composition
  Missing eligible path 'guestbook/accounts/recovery.py'
  Add an occurrence or change the coverage filters.
```

The `.typ` file contains the document and every definition it needs. Copy it anywhere and compile it with Typst 0.15, even after the checkout is gone. majas never runs Typst. See [Typst publishing](doc/typst.md) for preambles and their contract.

A resolved edition can also be saved as IR and published later, without the composition or the checkout:

```sh
majas book.yaml -4 comp -2 ir -o book.ir.json
majas book.ir.json -4 ir -2 typ --out-preamble book -o book.typ
```

Without a composition, `--in-content` publishes files in path order:

```sh
majas . -4 fs --in-content --in-include '**/*.py' -2 typ -o sources.typ
```

### Filesystem input

The two input flags are independent. `--in-document` interprets Majas's document layout: a directory's content file belongs to the directory rather than becoming a child, and section titles and order follow the document conventions. `--in-content` reads file contents. Without it, files are not opened for reading and nodes have no content.

| Input flags                  | Result                                                  | Replaces                                 |
| ---------------------------- | ------------------------------------------------------- | ---------------------------------------- |
| Neither (default)            | Discover paths without reading files.                   | `--in-mode tree`                         |
| `--in-content`               | Discover paths and read each file's exact text.         | `--in-mode literal`                      |
| `--in-document`              | Interpret the document structure without reading files. | New                                      |
| `--in-document --in-content` | Rebuild a document from its layout and file contents.   | The old default and `--in-mode document` |

**Breaking CLI change:** `--in-mode` has been removed. Add both flags to existing document reconstruction commands. If you previously passed a filename to `--in-content`, pass it to `--in-content-file` instead. Filesystem output options (including `--out-content`) and the `parseFilesystem` and `parseInventory` functions are unchanged.

Without `--in-document`, filesystem input uses the same discovery rules as exhaustive compositions:

- `--in-include` and `--in-exclude` are repeatable [picomatch](https://github.com/micromatch/picomatch) patterns, matched case-sensitively against `/`-separated paths relative to the input directory. Names beginning with a dot match like any other name, `**/*.py` also matches `manage.py`, includes form a union, and excludes win. Without includes, every file is selected.
- Inside a Git working tree, including a directory below the repository root or a linked working tree, ignored untracked files are omitted, using Git itself. Tracked files stay eligible. `.git` entries are never candidates. If a detected repository cannot be evaluated, the command fails; `--in-no-git` turns Git filtering off.
- Directory symbolic links are not followed. Links to files inside the root are allowed; dangling links and links leading outside the root are errors when they would be selected.
- Siblings are sorted by Unicode code point, files and directories together. Directories without selected files are omitted. Names such as `content.md` or `10 intro` are ordinary.
- With `--in-content`, discovery requires valid UTF-8 and keeps text exactly, including a byte order mark, line endings and the final newline. Narrow the selection to exclude other files.

Document reconstruction options require `--in-document`. Discovery options cannot be combined with `--in-document`.

## How it works

- `-4` means you're using majas "**for**" a format.
- `-2` means you're converting "**to**" a format.
- If `--from` is not provided, `majas` will try to **infer the input format** from the file extension. Ambiguity is an error.
- If you pass `stdin`, `--from` is **required**.
- All input is parsed into a generic **intermediate representation (IR)**.
- All output is generated from that IR: so conversion is always **format &rarr; IR &rarr; format**.

## Notes

- Currently implemented formats are IR JSON (`ir`), Markdown (`md`), filesystem trees (`fs`), compositions (`comp`), `nul`, and Typst output (`typ`). The JSON and XML examples above describe intended future formats; `ir` accepts the IR node JSON structure. `majas --help` marks output-only formats, and `majas --help FORMAT` lists the options of each direction. Reading `typ` fails as an unsupported direction; `.typ` files are still recognized by inference. Compositions are never inferred from a `.yaml` extension; use `-4 comp`.
- IR nodes can carry JSON metadata; see the [metadata contract](doc/metadata.md). IR JSON written by earlier versions remains valid input.
- The `nul` adapter takes no options. `majas -4 nul -2 ir` produces an empty IR node (`{}`) without reading input. Use `-2 nul` to discard the converted document and write zero bytes, even without `-n`.
- Markdown output rejects untitled non-root nodes and headings deeper than level six. Use `--out-html` to render deeper headings as accessible HTML; use `--in-html` to parse the exact generated HTML heading form back into the hierarchy. HTML heading parsing is disabled by default and is also disabled when `--in-depth` is less than six.
- Markdown-to-filesystem conversion stores root content in `content.md`. A section with children has a directory; a leaf is a file. A section with no body can omit its `content.md` when its heading is recoverable from its directory name and nesting. Otherwise, section content includes its original heading. When rebuilding, a directory without a content file is treated as a section without a body; the input directory itself is not a heading.
- By default filesystem output checks that ordered siblings already sort by Unicode code point. Use `--out-order nums` when splitting and `--in-order nums` when rebuilding to preserve other orders with numeric prefixes. `order ignore` does not preserve order. With `check` or `ignore`, numeric-looking names are not interpreted.
- With `--in-document`, filesystem input detects a single file with basename `content` in each directory, regardless of extension. Multiple matches are an error. Set the same full filename using `--out-content` and `--in-content-file` to override this rule. Output otherwise uses the source format's native extension, or `.txt` if it has none.
- Markdown rebuilding requires each section file's leading heading to match its path by default. Use `--out-title heading` to trust the stored heading after an explicit filename transformation, or `--out-title filename` to accept ordinary files without headings. Unsafe names and collisions are errors by default.
- CLI text output and generated files end in a newline by default. Use global `-n` or `--no-newline` to suppress adding one; existing trailing newlines are not removed. Markdown joins reuse existing line endings at section boundaries. The in-memory formatter API returns raw values without this CLI output policy.
- Use `--out-relative` to rebase generated section files to H1; this changes original heading depths and cannot be combined with `--out-header`. A custom header must be supplied symmetrically as `--out-header` and `--in-header` to be stripped when rebuilding. The filesystem `--in-newline` option explicitly removes one trailing line ending per input file and may remove a pre-existing line ending. There is no filesystem-specific output newline option; global `-n` controls output.
- With matching reversible options, Markdown splitting and rebuilding preserves the Markdown syntax tree, excluding source positions and formatting-only differences. Lossy filename transformations, custom headers that cannot be reconstructed, `order ignore`, relative headings, and newline changes can prevent this guarantee.
- Majas is **format-agnostic**, **language-agnostic**, and sometimes even **logic-agnostic**.
- It doesn't care what you're doing. But it _knows_ all data is a tree.
- Be careful: using `majas` means accepting the truth of its name.

## Programmatic API

The in-memory API separates conversion from I/O. Filesystem trees are strings for files and `Map<string, FSTree>` for directories.

```ts
import { emitFilesystem, emitMarkdown, parseFilesystem, parseMarkdown } from 'majas'

const document = parseMarkdown('# Notes\n\nHello')
const files = emitFilesystem(document, { order: 'nums' })
const fromFiles = parseFilesystem({ title: 'docs', children: files }, { order: 'nums' })
const markdown = emitMarkdown(fromFiles)
```

`parseIR` and `emitIR` handle the JSON IR format. `parseNul()` returns a document with an empty root, and `emitNul(document)` returns an empty string. `emitMarkdown` accepts `html` and `title` options; `parseMarkdown` accepts `depth` and `html`. All functions operate on values, without reading or writing files.

Publishing works on values too. A `Corpus` gives read access to the files below a root; `treeCorpus` builds one from an in-memory `FSTree`, and any object implementing `list`, `read` and optionally `ignored` can stand for another source.

```ts
import { builtinPreamble, emitComposition, emitTypst, parseComposition, parseInventory, treeCorpus } from 'majas'

const files = new Map([['src', new Map([['main.py', 'print("hi")\n']])]])
const skeleton = emitComposition(parseInventory(treeCorpus(files), { mode: 'tree', root: '.', git: 'off' }))
const book = parseComposition('title: Demo\ncontents:\n  src:\n    main.py:\n', () => treeCorpus(files))
const program = emitTypst(book, { preamble: builtinPreamble('book') })
```

`parseComposition` calls its corpus opener with the composition's root and Git setting, so the caller decides what the root refers to. Failures throw a `DiagnosticError` whose `diagnostics` hold the messages the CLI prints. `findPublicationError` and `validatePublication` check publication metadata from external sources.

## Changelog

### 3.1.0

- Added opt-in chapter statistics and a file index to Typst output
- Fixed redundant data being embedded in the generated Typst
- Added MessageFormat localization in composition settings for non-English generation
- Leanified bok style

### 3.0.0

- Added publishing of a working tree as a book: YAML compositions (`comp`) as input and output, literal and tree filesystem input modes with Git-aware discovery, and standalone Typst output (`typ`) with `default` and `book` preambles. See [Publishing source code as a book](#publishing-source-code-as-a-book).
- Added optional JSON metadata to IR nodes, typed by a generic parameter and preserved by the IR JSON codec. Metadata that would not serialize faithfully is rejected with its location.
- Added opt-in chapter statistics (`presentation.statistics`) and a file index appendix (`navigation.fileIndex`) to Typst output; see [Typst publishing](doc/typst.md#statistics-and-file-index).
- Added localization of the text majas adds to publications: compositions translate it under `messages`, with the plural rules and number formats of their `language`; see [Localization](doc/composition.md#localization).
- Added `--check` to validate an input without converting it.
- Formats now declare which directions they support, and help lists the options of each direction.
- Fixed format option parsing: boolean options no longer consume the next argument (`--out-html -2 md` works), and text options keep numeric-looking values as text (`--out-replace 0` works). Only invocations that previously failed change meaning.
- Fixed the `{n}` placeholder of filesystem headers and file names, which produced CRLF on Windows; it is now a line feed on every platform.
- Breaking: the exported `Format` type replaces `optionsSchema`, `accepts`, `emits`, `ignoresInput` and `create` with optional `input` and `output` capabilities, whose pipelines are asynchronous.

### 2.0.0

- Changed the filesystem layout to support Markdown split-and-rebuild conversions without a manifest. The input directory is now a container, root content uses `content.md` by default, and sections with children use directories with their own content files. Heading-only content files are omitted when the heading can be recovered from the directory name and nesting.
- Preserved original Markdown heading source in the IR and section files so reconstruction retains heading depths and inline structure. The in-memory filesystem parsing API now accepts format options.
- Added symmetric filesystem ordering modes: `check` validates the existing order by default, `nums` preserves order using numeric prefixes, and `ignore` skips order preservation. Ordering errors identify the conflicting sections and their directory.
- Added configurable content filenames and symmetric custom headers. Filesystem input detects a single `content` file regardless of extension by default and reports ambiguous matches.
- Added a global output newline policy: CLI text and generated files end in a newline by default, with `-n` to suppress adding one. Filesystem `--in-newline` optionally removes one input line ending; the redundant filesystem `--out-newline` option was removed.
- Changed default validation to reject unsafe names, collisions, and missing or mismatched section headings. Markdown title policies allow filename-authoritative or heading-authoritative reconstruction when needed.
- Added end-to-end Markdown syntax tree round-trip tests and documented which options can prevent round-tripping.

### 1.2.0

- Implemented Markdown output, including heading rebasing for filesystem content and configurable filename and heading title policies.
- Added opt-in accessible HTML headings beyond level six and parsing of the generated HTML heading form.
- Added filesystem output options for relative Markdown headings and trailing newlines.
- Added an in-memory conversion API with TypeScript declarations for Markdown, IR JSON, and filesystem trees.
- Fixed filesystem path input handling and declared missing ESLint configuration dependencies.

### 1.1.4

- Fixed @commander-js/extra-typings incorrectly being a devDependency

### 1.1.1

- `--infer` is now implicit when `--from` is not present
- Fixed errors related to the handling of missing config values

### 1.1.0

- Moved @types/fs-extra from dependencies to devDependencies

### 1.0.0

Initial release

> Markdown and JSON are similar. Everything else is detail.
