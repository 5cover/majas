import fs from 'fs-extra'
import p from 'path'
import { ensureTrailingNewline } from './util/string.js'

export type FSTree<File = string> = File | Map<string, FSTree<File>>

export function write(tree: FSTree, path: string, trailingNewline = false) {
  if (typeof tree === 'string') {
    fs.writeFileSync(path, trailingNewline ? ensureTrailingNewline(tree) : tree)
    return
  }
  fs.ensureDirSync(path)
  for (const [name, child] of tree) {
    write(child, p.resolve(path, name), trailingNewline)
  }
}

export function read(item: string | fs.Dirent<string>, encoding?: BufferEncoding): FSTree<string | undefined> {
  const [path, stat] =
    typeof item === 'string' ? [item, fs.statSync(item)] : [p.resolve(item.parentPath, item.name), item]
  if (!stat.isDirectory()) {
    return encoding === undefined ? undefined : fs.readFileSync(path, encoding)
  }
  const node = new Map<string, FSTree<string | undefined>>()
  for (const ent of fs.readdirSync(path, { encoding, withFileTypes: true })) {
    node.set(ent.name, read(ent, encoding))
  }
  return node
}
