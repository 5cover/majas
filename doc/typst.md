# Typst publishing

`-2 typ` writes one standalone [Typst](https://typst.app) program. majas never compiles it and never runs Typst: save it with `-o`, or pipe stdout into a compiler you manage.

```sh
majas book.yaml -4 comp -2 typ --out-preamble book -o book.typ
typst compile book.typ
```

Any IR tree can be published, including Markdown input, filesystem inventories and saved IR JSON. `typ` is output only.

## Compatibility

The program is written for Typst 0.15 and was tested with Typst 0.15.1. It uses only the standard library and the fonts bundled with Typst: no file, package, network access or project font. The output of a given majas release is deterministic for the same document, preamble and options. Identical PDF bytes across Typst versions or font sets are not promised.

## What is published

| Node                                  | Result                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Root                                  | `render-document`: document facts, navigation, then the body.                                                       |
| Level                                 | One heading at its depth, then its own body, then its children. Every level gets a heading, whatever the TOC depth. |
| File with content                     | A source listing, or literal text with `content.format: text`. Whitespace-only text is content.                     |
| File with empty content               | The heading and an explicit empty-file indication.                                                                  |
| File without content (tree inventory) | The heading alone. It is never shown as empty.                                                                      |
| Node without source metadata          | Its content as literal text, before its children. An untitled level is labeled `Untitled`.                          |

Text is data. Titles, paths, source text and metadata are embedded as JSON in a Typst string literal and decoded by Typst, so a file containing `#import`, `= heading`, a raw fence, a comment or quotes prints literally. Listings keep indentation and tabs; one final line ending is not displayed as an empty line, and the embedded data keeps the text exactly. Line numbers are logical: a wrapped continuation stays beside its source line.

Highlighting uses `content.language` when given, otherwise the extension of the file name; Typst shows unknown languages as plain text. `highlighting: false` wins over a language hint.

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

Every node is a dictionary with optional `title`, `content` and `metadata` keys, and `children: (ordered: bool, items: array)`, which is empty for leaves. An absent key stays absent, and metadata is the node's JSON data, including unknown namespaces. The same view is used at every depth.

### Helpers

The program defines these functions before the preamble; preambles may use them. Names beginning with `_majas-` are reserved for the traversal.

| Helper                                           | Result                                                                                                                                                                                                                           |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `majas-metadata(node, namespace)`                | A metadata namespace, or an empty dictionary.                                                                                                                                                                                    |
| `majas-source(node)`                             | The `source` record `(kind, path)`, or `none`.                                                                                                                                                                                   |
| `majas-title(node)`                              | The title, or `Untitled`.                                                                                                                                                                                                        |
| `majas-preference(node, key, fallback)`          | A `presentation` preference, or the fallback.                                                                                                                                                                                    |
| `majas-language(node)`                           | The highlighting language hint, or the source file extension, or `none`.                                                                                                                                                         |
| `majas-listing-text(node)`                       | The content without its final line ending.                                                                                                                                                                                       |
| `majas-document(node)`, `majas-navigation(node)` | The root's `document` and `navigation` namespaces.                                                                                                                                                                               |
| `majas-text-language`                            | A dictionary of `text` arguments (`lang`, `region`) for the root's `document.language`, parsed by majas with `Intl.Locale`; empty when there is no language or Typst cannot use it. Use it as `set text(..majas-text-language)`. |
| `majas-numbered(listing)`                        | A block listing with logical line numbers and indented wrapped continuations.                                                                                                                                                    |
| `majas-breakable(body)`                          | Adds invisible break opportunities inside long runs without spaces, so long lines wrap instead of overflowing. No character is added to the text.                                                                                |

Changes to the required functions, the data view or the helpers require a compatibility review.
