# Metadata contract

Every IR node may carry `metadata`: a JSON object, alongside `title`, `content` and `children`. No metadata is required to use majas, and IR without metadata remains valid everywhere. A present empty object is distinct from absent metadata.

## Typing

`IRNode<M>` and `Document<M>` take the metadata type as a parameter, propagated to children. The default is a generic JSON object.

- `JsonShape<M>` constrains `M` to JSON values, including through named interfaces, optional properties and recursive children. Functions, class instances such as `Date`, big integers and arrays that may hold `undefined` are rejected at compile time.
- A producer states what it supplies, for example `Document<PublicationMetadata>`. A consumer states what it understands with `M extends JsonShape<M> & Recognized<M, P>`: a compatible superset is accepted, and a conflicting definition of a recognized field fails to compile. `emitTypst` is such a consumer.
- Consumers that ignore metadata, such as Markdown, filesystem and IR output, accept any metadata.
- Parsed IR JSON is typed as generic JSON. TypeScript lets an object with an index signature be assigned to an interface whose properties are all optional, so the type system cannot by itself prevent claiming publication types for parsed data. Adapters therefore validate every field they recognize at runtime, and `validatePublication` establishes the publication vocabulary for external data.

## JSON fidelity

Metadata is checked where it is serialized: when writing and reading IR JSON, and when embedding a document in a Typst program. Values that would change meaning are rejected with the node (its child index path and title) and the property path: non-finite numbers (including `1e999` in parsed JSON, which would become infinity), cycles, functions, symbols, big integers, class instances, holes or `undefined` in arrays, symbol keys and custom `toJSON` methods. A value shared without a cycle is allowed. An `undefined` object property is treated as absent; `null`, `false`, `0`, empty strings, arrays and objects are kept. Unknown namespaces round-trip through IR JSON unchanged.

## Publication vocabulary

All namespaces and fields are optional, except the members of a present `source` record. Paths are normalized paths relative to the corpus root, using `/`.

| Metadata path                  | Type and meaning                                                                                                                                                                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source.kind`                  | `file` or `directory`. Editorial levels and the root have no `source`.                                                                                                                                                                               |
| `source.path`                  | Normalized path from the corpus root, or `.` for the root itself. Never a title or an absolute path.                                                                                                                                                 |
| `content.format`               | `source` (literal code, the default for files) or `text` (literal plain text). Describes the node's `content` string.                                                                                                                                |
| `content.language`             | Highlighting language. Without it, majas uses the file extension, which does not always name the language (`.s` may be assembly); set it when the extension is wrong. Independent of the publication language.                                       |
| `presentation.lineNumbers`     | Boolean. Logical line numbers for listings.                                                                                                                                                                                                          |
| `presentation.highlighting`    | Boolean. Syntax highlighting where a language is known. `false` wins over a language hint.                                                                                                                                                           |
| `presentation.showPath`        | Boolean. Show the original path with a file.                                                                                                                                                                                                         |
| `presentation.statistics`      | Boolean. Show the files, lines and size below a level with children. Default false.                                                                                                                                                                  |
| `presentation.pageBreakBefore` | Boolean. Start this level on a new page. Never inherited.                                                                                                                                                                                            |
| `document.authors`             | Ordered list of strings, on the root.                                                                                                                                                                                                                |
| `document.date`                | Literal string, on the root.                                                                                                                                                                                                                         |
| `document.description`         | String, on the root.                                                                                                                                                                                                                                 |
| `document.language`            | Natural-language tag, on the root. Selects the plural rules and number formats of the text majas adds.                                                                                                                                               |
| `document.messages`            | On the root: translations of the text majas adds, by message name (`files`, `lines`, `fileIndex`, `emptyFile`, `untitled`), as ICU MessageFormat strings. See [Localization](composition.md#localization).                                           |
| `navigation.toc`               | Boolean, on the root. Show the table of contents.                                                                                                                                                                                                    |
| `navigation.tocDepth`          | Positive integer, on the root. Deepest level listed, the first level being 1.                                                                                                                                                                        |
| `navigation.fileIndex`         | Boolean, on the root. Add an index of the published files, arranged as their directory tree. Default false.                                                                                                                                          |
| `inventory`                    | On an inventory root: portable `root`, optional `include` and `exclude` lists, and `git` (`auto` or `off`). Lets an inventory saved as IR be written as a composition. Never causes a renderer to access files, and is not embedded in Typst output. |

Producers:

| Producer                                           | Metadata                                                                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tree inventory                                     | `source` on every node, `inventory` on the root. No file content.                                                                                |
| Literal inventory                                  | The same, with the exact text of each file as content.                                                                                           |
| Composition                                        | `source` on files and directories, materialized `presentation` on each occurrence, `content` hints, and `document` and `navigation` on the root. |
| Markdown, document filesystem, IR without metadata | None.                                                                                                                                            |

Presentation preferences are materialized on each occurrence by the composition adapter: renderers never look up ancestors, so an extracted subtree keeps its preferences. Unrecognized namespaces are ignored by renderers.
