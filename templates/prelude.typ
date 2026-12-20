// Public helpers available to preambles. Every node is a dictionary with optional `title`, `content` and `metadata`
// keys, and `children: (ordered: bool, items: array)`.

#let majas-metadata(node, namespace) = node.at("metadata", default: (:)).at(namespace, default: (:))

// The source record `(kind: "file" | "directory", path: str)`, or none.
#let majas-source(node) = node.at("metadata", default: (:)).at("source", default: none)

// The display title, or a neutral label for an untitled node.
#let majas-title(node) = node.at("title", default: "Untitled")

// A presentation preference of the node, or the fallback when unspecified.
#let majas-preference(node, key, fallback) = majas-metadata(node, "presentation").at(key, default: fallback)

// The explicit language hint, else the extension of the source file name, else none.
#let majas-language(node) = {
  let hint = majas-metadata(node, "content").at("language", default: none)
  if hint != none { return hint }
  let source = majas-source(node)
  if source == none or source.kind != "file" { return none }
  let name = source.path.split("/").last()
  let dot = name.position(".")
  if dot == none or dot == 0 { none } else { name.split(".").last() }
}

// The node content without its final line ending, so a listing shows no phantom empty line.
#let majas-listing-text(node) = {
  let text = node.content
  if text.ends-with("\r\n") { text.slice(0, -2) } else if text.ends-with("\n") { text.slice(0, -1) } else { text }
}

// Values majas derived from the tree: optional occurrence, statistics and fileIndex.
#let majas-derived(node) = node.at("derived", default: (:))

// The statistics of a level with children, such as "18 files, 2,416 lines and 78.4 KiB" separated by middle dots, or
// none when not requested. Lines and size are omitted when some file content is unknown.
#let majas-statistics(node) = {
  let statistics = majas-derived(node).at("statistics", default: none)
  if statistics == none { return none }
  let shown = statistics.display
  let parts = (shown.files + if statistics.files == 1 { " file" } else { " files" },)
  if "lines" in shown { parts.push(shown.lines + if statistics.lines == 1 { " line" } else { " lines" }) }
  if "size" in shown { parts.push(shown.size) }
  parts.join([ #sym.dot.c ])
}

// The index of published files as their directory tree, with links to the page of every occurrence, or none when not
// requested or empty.
#let majas-file-index(root, indent: 1.2em) = {
  let entries = majas-derived(root).at("fileIndex", default: ())
  if entries.len() == 0 { return none }
  context {
    let locations = (:)
    for marker in query(<majas-occurrence>) { locations.insert(str(marker.value), marker.location()) }
    for entry in entries {
      let name = raw(if entry.kind == "directory" { entry.name + "/" } else { entry.name })
      let pages = entry
        .at("occurrences", default: ())
        .map(id => {
          let location = locations.at(str(id))
          let pattern = location.page-numbering()
          link(location, numbering(if pattern == none { "1" } else { pattern }, ..counter(page).at(location)))
        })
      block(above: 0.5em, below: 0.5em, pad(left: entry.depth * indent, if pages.len() == 0 { name } else {
        [#name #box(width: 1fr, repeat[.]) #pages.join(", ")]
      }))
    }
  }
}

// Document facts of the root: optional authors, date, description and language.
#let majas-document(node) = majas-metadata(node, "document")

// Navigation settings of the root: optional toc and tocDepth.
#let majas-navigation(node) = majas-metadata(node, "navigation")

// A block listing with logical line numbers. Wrapped continuations stay beside their source line, indented.
#let majas-numbered(listing, number-style: it => text(fill: luma(140), it), hanging: 2em) = {
  show raw.where(block: true): it => grid(
    columns: (auto, 1fr),
    column-gutter: 0.8em,
    row-gutter: par.leading,
    ..it
      .lines
      .map(line => (
        align(right, number-style(str(line.number))),
        par(hanging-indent: hanging, line),
      ))
      .flatten(),
  )
  listing
}

// Adds invisible break opportunities inside long runs without spaces, so long source lines wrap instead of
// overflowing. No character is added to the text.
#let majas-breakable(body, run: 16) = {
  show raw.line: it => {
    show regex("\S{" + str(run) + "}"): part => part + box(width: 0pt)
    it
  }
  body
}
