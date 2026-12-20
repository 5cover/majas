// Shared traversal. It renders each node's own body, then its children in order, and passes the combined content to
// render-document (root, depth 0) or render-section (depth 1 and below). It iterates instead of recursing, so
// nesting depth is not limited by the function call depth.

// The whole preamble contract is required, even for documents that do not exercise every function.
#for (name, definition) in (
  ("render-document", render-document),
  ("render-section", render-section),
  ("render-source", render-source),
  ("render-text", render-text),
  ("render-empty-file", render-empty-file),
) {
  assert(type(definition) == function, message: "the preamble must define " + name + " as a function")
}

#let _majas-local(node, depth) = {
  if "content" not in node { return none }
  let source = majas-source(node)
  let file = source != none and source.kind == "file"
  let format = majas-metadata(node, "content").at("format", default: none)
  if file and node.content == "" { render-empty-file(node, depth) }
  else if format == "source" or (format == none and file) { render-source(node, depth) }
  else { render-text(node, depth) }
}

#let _majas-publish(root) = {
  let stack = ((node: root, depth: 0, next: 0, parts: (_majas-local(root, 0),)),)
  let result = none
  while stack.len() > 0 {
    let top = stack.last()
    let items = majas-children(top.node)
    if top.next < items.len() {
      let child = items.at(top.next)
      stack.at(-1).next += 1
      // A file occurrence listed in the file index is marked at the start of its body, after its heading.
      let occurrence = majas-derived(child).at("occurrence", default: none)
      let marker = if occurrence != none { [#metadata(occurrence)<majas-occurrence>] }
      stack.push((node: child, depth: top.depth + 1, next: 0, parts: (marker, _majas-local(child, top.depth + 1))))
    } else {
      let frame = stack.pop()
      let body = frame.parts.join()
      let rendered = if frame.depth == 0 { render-document(frame.node, body) } else {
        render-section(frame.node, frame.depth, body)
      }
      if stack.len() == 0 { result = rendered } else { stack.at(-1).parts.push(rendered) }
    }
  }
  result
}
