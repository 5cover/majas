# Compositions

A composition is a portable recipe that selects and orders files of a working tree for publication. Reading it with `-4 comp` resolves it against the files below its root and produces an ordered IR tree carrying the actual text. Writing `-2 comp` describes a filesystem inventory, produced by `-4 fs` without `--in-document`, as an editable composition. There is no need to read file contents to produce the recipe.

The machine-readable schema is [`schemas/composition.schema.json`](../schemas/composition.schema.json), with [valid and invalid examples](../schemas/examples). The schema cannot check ordering, path containment, filesystem kinds or coverage; majas checks those when resolving.

## YAML profile

- One UTF-8 document, parsed as YAML 1.2 with the Core schema. Several documents in one input are rejected.
- Mapping order is significant: it is the reading order. Tools that sort mappings change the edition.
- Keys are strings. A key that YAML resolves to another type, such as an unquoted `10`, `true` or `null`, is rejected; quote it (`'10':`) to use it as a name. Quoted keys keep their spelling and position.
- Repeated sibling keys are rejected, naming both positions.
- Anchors, aliases, merge keys through aliases, and tags are rejected, so a composition is a finite, explicit tree.
- Unknown fields are rejected.

## Top-level fields

| Field                | Meaning                                                                                                                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contents`           | Required. Ordered mapping of levels. Its synthetic root adds no chapter. `{}` is an empty selection.                                                                                     |
| `root`               | Directory of the corpus, relative to the working directory of the invocation, not to the composition file. Default `.`. It may point to a parent directory; absolute paths are rejected. |
| `title`              | Publication title.                                                                                                                                                                       |
| `authors`            | Ordered list of author names.                                                                                                                                                            |
| `date`               | Literal date string. No date is generated.                                                                                                                                               |
| `description`        | Description of the publication.                                                                                                                                                          |
| `language`           | Natural-language tag, such as `en` or `fr-CA`. Selects the plural rules and number formats of the text majas adds.                                                                       |
| `messages`           | Translations of the text majas adds, see [Localization](#localization).                                                                                                                  |
| `style`              | Validation policy, see below.                                                                                                                                                            |
| `include`, `exclude` | Discovery patterns. They define the files an exhaustive edition must reference.                                                                                                          |
| `git`                | `auto` (default) filters discovery with Git ignore rules when a repository governs the root; `off` does not.                                                                             |
| `presentation`       | Preferences inherited by every level.                                                                                                                                                    |
| `navigation`         | `toc` (boolean), `tocDepth` (positive integer, the first level being 1) and `fileIndex` (boolean, default false).                                                                        |

## Localization

majas adds a little text to publications: chapter statistics, the title of the file index, the empty-file indication and the label of untitled levels. It is English unless the composition translates it under `messages`, as [ICU MessageFormat](https://unicode-org.github.io/icu/userguide/format_parse/messages/) strings. Plural forms and numbers follow the rules of `language` from the Unicode CLDR data built into Node.js, so a translation only names its words; no language needs support in majas itself.

```yaml
language: fr
messages:
  files: '{count, plural, one {# fichier} other {# fichiers}}'
  lines: '{count, plural, one {# ligne} other {# lignes}}'
  fileIndex: Index des fichiers
  emptyFile: Fichier vide
  untitled: Sans titre
```

With these messages, a chapter shows 1 fichier &middot; 2 416 lignes &middot; 78,4 KiB, and 0 ligne for an empty file, as French uses the singular for zero.

| Message     | Argument | Default                                         |
| ----------- | -------- | ----------------------------------------------- |
| `files`     | `count`  | `{count, plural, one {# file} other {# files}}` |
| `lines`     | `count`  | `{count, plural, one {# line} other {# lines}}` |
| `fileIndex` |          | `File index`                                    |
| `emptyFile` |          | `Empty file`                                    |
| `untitled`  |          | `Untitled`                                      |

Each message is checked when the composition is read: invalid syntax, a missing `other` form or an argument the message does not receive is reported with its position. Absent messages keep their English default. Typst translates its own terms, such as the title of the table of contents, from `language`.

## Levels

A level is one occurrence in the publication, with its own heading. Its key is a nonempty string, unique among its siblings. Its value is either empty (null), a leaf without metadata, or a mapping of child levels with an optional metadata entry under the empty key `''`:

```yaml
contents:
  guestbook:
    '': { title: Application }
    settings.py:
```

The metadata entry may appear anywhere among the children; it adds no heading, depth or position.

| Property of `''` | Meaning                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------------------- |
| `path` absent    | The key is the path, relative to the nearest inherited directory.                                           |
| `path` string    | This relative path is used instead of the key, so different keys can refer to the same object.              |
| `path: null`     | An editorial level without a filesystem object. It keeps the inherited directory.                           |
| `title`          | Display title. Otherwise the key is displayed as written, even when it contains a path.                     |
| `presentation`   | Overrides inherited preferences for this level and its descendants.                                         |
| `content`        | Hints for a file: `format` (`source` or `text`) and `language` (a highlighting language, such as `python`). |

Rules:

- A file is a leaf. A directory needs at least one child level; a directory with only metadata is an error. An editorial level needs at least one child.
- Directories may appear several times, for example to select different files of the same `tests` directory in two places.
- Content hints apply to files only.
- Scalar bodies and implicit directory expansion do not exist: every selected file is named.

## Paths

- Paths use `/` and are read literally: no globs, no `~`, no environment variables. Backslashes, absolute, drive-qualified and network paths are rejected.
- A path resolves against the nearest inherited directory: a directory level establishes a new one, an editorial level keeps it, and leaving a branch restores the parent's. `.`, `..` and skipped levels are allowed, but the result must stay inside the root.
- File identity is the normalized path from the root: `a/../b.py` and `b.py` are the same file. Separate hard-linked names are separate files. Names are matched exactly as spelled in their directory, even on hosts that would accept another case.
- Physical containment is checked on the object actually read, following symbolic links: a link cannot reach outside the root.

## Validation policy

| `style` field | Default  | Meaning                                                                                                                                                                                                                        |
| ------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `hierarchy`   | `strict` | Relationship between a filesystem level and the nearest inherited directory: an immediate child (`strict`), any path below it (`descendants`), or any path inside the root (`unrestricted`). Editorial levels are transparent. |
| `duplicates`  | `false`  | Whether a file may be referenced more than once.                                                                                                                                                                               |
| `exhaustive`  | `false`  | Whether every eligible file of the discovery must be referenced.                                                                                                                                                               |

The hierarchy test applies to normalized paths, so a redundant expression is harmless when the resulting relationship is allowed.

With `exhaustive: true`, majas discovers eligible files exactly like `-4 fs` without `--in-document` with the same `include`, `exclude` and `git` settings, and lists every unreferenced one in stable order. A referenced file need not be eligible; it must still exist, be readable and be contained. New files never change the edition: majas reports them and the editor decides where they belong.

## Resolution

Each level becomes one node of an ordered tree, in reading order. Files carry their exact UTF-8 text and `source` metadata with their normalized path; directories carry `source` metadata too; editorial levels carry neither. Presentation preferences (`lineNumbers`, `highlighting`, `showPath`, `statistics`) inherit property by property, the nearest explicit value winning, and are written on each occurrence; unspecified preferences stay absent. `pageBreakBefore` applies to its own level only. Document facts and navigation settings are written on the root. See the [metadata contract](metadata.md).

## Diagnostics

Errors name the input (or `<stdin>`), the line and column, the trail of keys, the original expression and the resolved path, and the rule that failed:

```text
book.yaml:10:5: Authentication / Test of access
  path '../tests/test_access.py' resolves to 'tests/test_access.py'
  strict hierarchy requires an immediate child of 'accounts'
```

Independent errors are all reported, in document order. `--check` performs every check of a real conversion, including reading files and coverage, and prints nothing on success.

## Composition output

`-2 comp` writes explicit directory mappings and file leaves in the order of the inventory, with the recorded `root`, `include`, `exclude` and `git` settings, quoting names whose spelling YAML would change. Reading it back from the same working directory selects the same files in the same hierarchy. Only path-backed inventories can be written: nodes without source paths, paths that are not immediate children of their parent and directories without children are rejected. A display title differing from the file name is kept as `'': { title: ... }`.
