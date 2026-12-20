# Typst publishing

`-2 typ` writes one standalone [Typst](https://typst.app) program. majas never compiles it and never runs Typst: save it with `-o`, or pipe stdout into a compiler you manage.

```sh
majas book.yaml -4 comp -2 typ --out-preamble book -o book.typ
typst compile book.typ
```

Any IR tree can be published, including Markdown input, filesystem inventories and saved IR JSON. `typ` is output only.

## Division of work

The Typst program is a template over a view model that majas prepares, much as a view template renders a model prepared by the application.

- TypeScript prepares the view model. It walks the IR once, while emitting, and performs every computation on domain data: interpreting metadata, counting, measuring, sorting, building indexes, and producing localized copy: numbers, sizes, plural forms and translated messages. Results are embedded as data in the `derived` key of the data view and in data bindings, computed with the libraries of the JavaScript ecosystem, type-checked, and covered by ordinary unit tests.
- Typst expresses the document from that model. Templates may use control flow (conditionals, loops over prepared collections, dispatch on what a node is), arrange, separate and style elements, and resolve what exists only in the typeset document, such as page numbers, links and context. They do not compute domain values or write copy of their own; if a template needs either, majas derives it.
- The alternative, generating fully expanded ("inert") Typst from TypeScript, would move the expression of the document into string-generation code, with its loops, structure and escaping to get right and test, and would leave preambles nothing to customize. Instead, the generated program is fixed text (helpers, preamble, traversal) followed by data bindings, and preambles remain ordinary templates.

New publication features follow the same split: compute in TypeScript, embed as data, express in a helper or preamble.

## Compatibility

The program is written for Typst 0.15 and was tested with Typst 0.15.1. It uses only the standard library and the fonts bundled with Typst: no file, package, network access or project font. The output of a given majas release is deterministic for the same document, preamble and options. Numbers are formatted for the document language, or English without one, with the Unicode locale data of the Node.js version running majas; the host locale is never used. Identical PDF bytes across Typst versions or font sets are not promised.

## What is published

| Node                                  | Result                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Root                                  | `render-document`: document facts, navigation, then the body.                                                       |
| Level                                 | One heading at its depth, then its own body, then its children. Every level gets a heading, whatever the TOC depth. |
| File with content                     | A source listing, or literal text with `content.format: text`. Whitespace-only text is content.                     |
| File with empty content               | The heading and an explicit empty-file indication.                                                                  |
| File without content (tree inventory) | The heading alone. It is never shown as empty.                                                                      |
| Node without source metadata          | Its content as literal text, before its children. An untitled level is labeled `Untitled`, or its translation.      |

Text is data. Titles, paths, source text and metadata are embedded as JSON in a Typst string literal and decoded by Typst, so a file containing `#import`, `= heading`, a raw fence, a comment or quotes prints literally. Listings keep indentation and tabs; one final line ending is not displayed as an empty line, and the embedded data keeps the text exactly. Line numbers are logical: a wrapped continuation stays beside its source line.

Highlighting uses `content.language` when given, otherwise the extension of the file name. The extension is only a guess: Typst matches a language against the names and extensions of the syntaxes it bundles, which are not listed officially, so set `content.language` when the extension is ambiguous, such as `asm` for a `.s` file. Typst shows unknown languages as plain text. `highlighting: false` wins over a language hint.

### Statistics and file index

Both are opt-in, in both built-in preambles.

- With `presentation.statistics: true`, a level with children shows, after its heading, the number of files, lines and UTF-8 bytes of its whole editorial subtree, for example 18 files &middot; 2,416 lines &middot; 78.4 KiB. Totals describe the material below the level, which may come from several directories, and count every occurrence of a repeated file. Lines are counted by line feed, plus an unterminated last line. When some file content is unknown, as in a tree inventory, only the number of files is shown.
- With `navigation.fileIndex: true`, an unnumbered `File index` appendix lists the published files as their directory tree, rebuilt from the source paths of the IR without filesystem access. Siblings are sorted by Unicode code point, independently of the editorial order; intermediate directories appear even without a level of their own; editorial levels and directories without published files do not. A file occurring several times is listed once, with a link to the page of each occurrence.

## Preambles

`--out-preamble NAME` selects a built-in preamble, `default` unless specified. `--out-preamble-file PATH` embeds a complete custom preamble instead; the two are mutually exclusive.

| Preamble  | Defaults                                                                                                                                                                         |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default` | Canonical Typst elements without added styling. A TOC, source paths, line numbers and highlighting appear only when the document requests them.                                  |
| `book`    | A5 reading edition: title page, clickable table of contents, numbered headings, source paths, line numbers, highlighting for known languages, and wrapping of long source lines. |

Both honor explicit `presentation` and `navigation` preferences. `tocDepth` limits the table of contents without enabling one that `toc: false` disabled, and never removes levels from the body.

The readable sources are in [`templates/preambles`](../templates/preambles); copy `default.typ` to start a custom preamble. A custom preamble is code you choose to run: majas embeds it byte for byte without resolving its imports or validating it. To keep the publication standalone, it should not read files, import packages or depend on its environment. Errors in it are only detected when you compile.

## Preamble contract

A preamble replaces the whole set of definitions below; there is no merging or fallback. Every function is required: the program fails to compile if one is missing, even when the document never uses it.

| Function                            | Responsibility                                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| `render-document(node, body)`       | The root, at depth 0. Present document facts and navigation, and place `body` once.             |
| `render-section(node, depth, body)` | A level at depth 1 or deeper. Create one heading and place `body` once.                         |
| `render-source(node, depth)`        | The source listing of a node with content, with its optional path and line numbers. No heading. |
| `render-text(node, depth)`          | Literal text of a node with content. No heading.                                                |
| `render-empty-file(node, depth)`    | The indication of an empty file. No heading.                                                    |

The traversal renders a node's own body (one of the last three functions, or nothing when it has no content), then its children in order, and passes the combined content as `body`. It iterates instead of recursing, so depth is not limited by Typst's function call depth.

### Data view

Every node is a dictionary with optional `title`, `content`, `metadata`, `derived` and `children` keys; `children: (ordered: bool, items: array)` is present only for nodes with children. An absent key stays absent. `metadata` is the node's JSON data, including unknown namespaces, without what only majas uses: the `inventory` record, `content.language`, which is resolved into `derived.language`, and `document.messages`, embedded formatted in `majas-messages`. A metadata object emptied by these removals is omitted; an empty one in the IR is kept. The same view is used at every depth.

`derived` holds what majas computed from the tree, when requested:

| Key          | Node                                                | Value                                                                                                                          |
| ------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `language`   | File                                                | The highlighting language: `content.language`, or the extension of the source file name when it has one.                       |
| `occurrence` | File, with a file index                             | Number of the occurrence in reading order, from 0.                                                                             |
| `statistics` | Level with children, with `presentation.statistics` | Localized text: `files`, and `lines` and `size` when every content is known, such as `18 files`, `2,416 lines` and `78.4 KiB`. |
| `fileIndex`  | Root, with `navigation.fileIndex`                   | Entries in tree order: `name`, `kind` (`file` or `directory`), `depth` from 0, and `occurrences` for files.                    |

Derived values are embedded only when the document requests them, except `language`, which every listing uses, so templates decide from their presence. Omitting values nobody requested keeps the generated document small.

The traversal starts the body of every indexed file occurrence with an invisible `metadata` element holding its occurrence number and labeled `<majas-occurrence>`, so page references point after the heading.

### Helpers

The program defines these functions before the preamble; preambles may use them. Names beginning with `_majas-` are reserved for the traversal.

| Helper                                           | Result                                                                                                                                                                                                                           |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `majas-metadata(node, namespace)`                | A metadata namespace, or an empty dictionary.                                                                                                                                                                                    |
| `majas-source(node)`                             | The `source` record `(kind, path)`, or `none`.                                                                                                                                                                                   |
| `majas-title(node)`                              | The title, or `Untitled`.                                                                                                                                                                                                        |
| `majas-preference(node, key, fallback)`          | A `presentation` preference, or the fallback.                                                                                                                                                                                    |
| `majas-language(node)`                           | The derived highlighting language, or `none`.                                                                                                                                                                                    |
| `majas-listing-text(node)`                       | The content without its final line ending.                                                                                                                                                                                       |
| `majas-document(node)`, `majas-navigation(node)` | The root's `document` and `navigation` namespaces.                                                                                                                                                                               |
| `majas-text-language`                            | A dictionary of `text` arguments (`lang`, `region`) for the root's `document.language`, parsed by majas with `Intl.Locale`; empty when there is no language or Typst cannot use it. Use it as `set text(..majas-text-language)`. |
| `majas-messages`                                 | A dictionary of the text majas adds, formatted for the document language: `fileIndex`, `emptyFile` and `untitled`.                                                                                                               |
| `majas-children(node)`                           | The children of the node in order, empty for a leaf.                                                                                                                                                                             |
| `majas-derived(node)`                            | The node's `derived` values, or an empty dictionary.                                                                                                                                                                             |
| `majas-statistics(node)`                         | The statistics of the node as content, its parts separated by middle dots, or `none` when not requested.                                                                                                                         |
| `majas-file-index(root)`                         | The file index as content, with links to every occurrence, or `none` when not requested or empty.                                                                                                                                |
| `majas-numbered(listing)`                        | A block listing with logical line numbers and indented wrapped continuations.                                                                                                                                                    |

Changes to the required functions, the data view or the helpers require a compatibility review.

Typst does not currently support emergency line breaking for overlong, unbreakable text runs. Consequently, some source content, such as long identifiers, uninterrupted strings or Markdown table separators, may overflow the available page width. Majas deliberately avoids workarounds involving artificial breakpoints or invisible characters, as these can compromise text fidelity, copying, searchability and wrapping quality. Line breaking is delegated to Typst, and this limitation will be reassessed when native support becomes available. See [Typst issue #674](https://github.com/typst/typst/issues/674).
