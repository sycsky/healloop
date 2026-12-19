// 解析 git diff 的统一格式，按文件拆开，并算出新旧行号

export interface DiffLine { type: 'ctx' | 'add' | 'del' | 'hunk' | 'meta'; oldNo?: number; newNo?: number; text: string }

export interface DiffFile {
  path: string
  oldPath: string
  change: 'modified' | 'added' | 'deleted' | 'renamed' | 'binary'
  added: number
  removed: number
  lines: DiffLine[]
}

const stripPrefix = (p: string) => p.replace(/^"?[ab]\//, '').replace(/"$/, '')

export function parseDiff(text: string): DiffFile[] {
  const files: DiffFile[] = []
  let file: DiffFile | null = null
  let oldNo = 0
  let newNo = 0
  let inHunk = false

  const start = (path: string, oldPath = path): DiffFile => {
    file = { path, oldPath, change: 'modified', added: 0, removed: 0, lines: [] }
    files.push(file)
    inHunk = false
    return file
  }

  for (const line of text.replace(/\n$/, '').split('\n')) {
    if (line.startsWith('diff --git ')) {
      const m = line.match(/^diff --git (\S+) (\S+)$/)
      start(m ? stripPrefix(m[2]) : line.slice(11), m ? stripPrefix(m[1]) : '')
      continue
    }
    const f = file ?? start('')
    if (!inHunk) {
      if (line.startsWith('new file mode')) f.change = 'added'
      else if (line.startsWith('deleted file mode')) f.change = 'deleted'
      else if (line.startsWith('rename from ')) { f.oldPath = line.slice(12); f.change = 'renamed' }
      else if (line.startsWith('rename to ')) f.path = line.slice(10)
      else if (line.startsWith('Binary files')) f.change = 'binary'
      else if (line.startsWith('--- ')) { if (line !== '--- /dev/null') f.oldPath = stripPrefix(line.slice(4)) }
      else if (line.startsWith('+++ ')) { if (line !== '+++ /dev/null') f.path = stripPrefix(line.slice(4)) }
    }
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/)
    if (hunk) {
      oldNo = Number(hunk[1])
      newNo = Number(hunk[2])
      inHunk = true
      f.lines.push({ type: 'hunk', text: line })
      continue
    }
    if (!inHunk) continue
    if (line.startsWith('+')) { f.lines.push({ type: 'add', newNo: newNo++, text: line.slice(1) }); f.added++ }
    else if (line.startsWith('-')) { f.lines.push({ type: 'del', oldNo: oldNo++, text: line.slice(1) }); f.removed++ }
    else if (line.startsWith('\\')) f.lines.push({ type: 'meta', text: line })
    else f.lines.push({ type: 'ctx', oldNo: oldNo++, newNo: newNo++, text: line.slice(1) })
  }
  return files.filter(f => f.path || f.lines.length)
}
