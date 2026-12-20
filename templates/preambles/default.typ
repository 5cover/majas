// majas preamble: default
//
// Canonical Typst elements without added visual styling. A table of contents, source paths, line numbers and
// highlighting appear only when the document requests them.
//
// A preamble defines five functions, called by the majas traversal:
//
//   render-document(node, body)      the root; body holds its own text and all levels below it
//   render-section(node, depth, body) a level at depth 1 or deeper; creates its heading and places body once
//   render-source(node, depth)       a source listing, without a heading
//   render-text(node, depth)         literal text, without a heading
//   render-empty-file(node, depth)   the indication of an empty file, without a heading
//
// The helpers defined before the preamble (majas-title, majas-source, majas-preference and others) may be used.
// Copy this file to start a custom preamble, and pass it with --out-preamble-file.

#let render-document(node, body) = {
  let facts = majas-document(node)
  set document(
    title: node.at("title", default: none),
    author: facts.at("authors", default: ()),
    description: facts.at("description", default: none),
  )
  set text(..majas-text-language)
  if "title" in node { title(node.title) }
  if "authors" in facts and facts.authors.len() > 0 { par(facts.authors.join(", ")) }
  if "date" in facts { par(facts.date) }
  if "description" in facts { par(facts.description) }
  let navigation = majas-navigation(node)
  if navigation.at("toc", default: false) { outline(depth: navigation.at("tocDepth", default: none)) }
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
  if statistics != none { par(statistics) }
  body
}

#let render-source(node, depth) = {
  let source = majas-source(node)
  if majas-preference(node, "showPath", false) and source != none { par(raw(source.path)) }
  let language = if majas-preference(node, "highlighting", false) { majas-language(node) } else { none }
  let listing = raw(majas-listing-text(node), block: true, lang: language)
  if majas-preference(node, "lineNumbers", false) { majas-numbered(listing) } else { listing }
}

#let render-text(node, depth) = raw(node.content, block: true)

#let render-empty-file(node, depth) = text(fill: luma(120), emph(majas-messages.emptyFile))
