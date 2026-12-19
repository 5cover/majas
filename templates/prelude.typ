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

// Document facts of the root: optional authors, date, description and language.
#let majas-document(node) = majas-metadata(node, "document")

// Navigation settings of the root: optional toc and tocDepth.
#let majas-navigation(node) = majas-metadata(node, "navigation")

// Text language and region arguments for a natural-language tag such as "en-US", or none if it is not of that form.
#let majas-text-language(tag) = {
  if tag == none { return (:) }
  let parts = tag.split("-")
  if parts.first().match(regex("^[A-Za-z]{2,3}$")) == none { return (:) }
  let arguments = (lang: lower(parts.first()))
  if parts.len() > 1 and parts.at(1).match(regex("^[A-Za-z]{2}$")) != none { arguments.region = upper(parts.at(1)) }
  arguments
}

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
