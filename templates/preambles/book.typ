// majas preamble: book
//
// A reading edition for sustained reading on a compact page: a clickable table of contents, source paths, logical
// line numbers, syntax highlighting for known languages and wrapping of long source lines. Explicit preferences in
// the document override these defaults. See the default preamble for the function contract.

#let _book-secondary = luma(140)

#let render-document(node, body) = {
  let facts = majas-document(node)
  set document(
    title: node.at("title", default: none),
    author: facts.at("authors", default: ()),
    description: facts.at("description", default: none),
  )
  set page(paper: "a5", margin: (x: 1.6cm, y: 1.8cm), numbering: "1")
  set text(size: 9.5pt, ..majas-text-language)
  set par(justify: false, leading: 0.6em)
  set heading(numbering: "1.1")
  show heading: set block(above: 1.4em, below: 0.7em)
  show heading.where(level: 1): it => {
    pagebreak(weak: true)
    set text(size: 15pt)
    it
  }
  show heading.where(level: 2): set text(size: 12.5pt)
  show heading.where(level: 3): set text(size: 11pt)
  show heading: it => if it.level > 3 { block(text(size: 10pt, weight: "semibold", it)) } else { it }
  show raw: set text(size: 7.8pt)
  set raw(tab-size: 4)
  show outline.entry.where(level: 1): set text(weight: "semibold")

  if "title" in node {
    align(center + horizon, {
      text(size: 22pt, weight: "bold", node.title)
      if "authors" in facts and facts.authors.len() > 0 {
        v(1em)
        text(size: 11pt, facts.authors.join(", "))
      }
      if "date" in facts {
        v(0.5em)
        text(size: 10pt, facts.date)
      }
      if "description" in facts {
        v(1.5em)
        block(width: 80%, text(size: 10pt, facts.description))
      }
    })
    pagebreak(weak: true)
  }
  let navigation = majas-navigation(node)
  if navigation.at("toc", default: true) {
    outline(depth: navigation.at("tocDepth", default: none))
    pagebreak(weak: true)
  }
  body
  let files = majas-file-index(node)
  if files != none {
    heading(numbering: none, majas-messages.fileIndex)
    files
  }
}

#let render-section(node, depth, body) = {
  if majas-preference(node, "pageBreakBefore", false) { pagebreak(weak: true) }
  heading(level: depth, majas-title(node))
  let statistics = majas-statistics(node)
  if statistics != none { block(below: 0.9em, text(size: 8pt, fill: luma(110), statistics)) }
  body
}

#let _book-path(node) = {
  let source = majas-source(node)
  if source != none and source.path != none and source.path != majas-title(node) and majas-preference(node, "showPath", true) {
    block(below: 0.4em, text(size: 7.5pt, fill: _book-secondary, raw(source.path)))
  }
}

#let render-source(node, depth) = {
  _book-path(node)
  let language = if majas-preference(node, "highlighting", true) { majas-language(node) } else { none }
  let listing = raw(majas-listing-text(node), block: true, lang: language)
  block(
    width: 100%,
    breakable: true,
    if majas-preference(node, "lineNumbers", true) {
      majas-numbered(listing, number-style: it => text(fill: _book-secondary, it))
    } else {
      listing
    },
  )
}

#let render-text(node, depth) = {
  _book-path(node)
  block(width: 100%, inset: (y: 0.3em), raw(majas-listing-text(node), block: true))
}

#let render-empty-file(node, depth) = {
  _book-path(node)
  block(text(size: 8.5pt, fill: luma(130), emph(majas-messages.emptyFile)))
}
