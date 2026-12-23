import type { Project, Scene } from './studio-types'

export type Severity = 'info' | 'warn' | 'error'
export interface Notice {
  severity: Severity
  message: string
}

const MARKUP = /^[*~!+-]+/

export function splitLines(v: string) {
  return v
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
}

export function cleanLine(v: string) {
  return v.replace(MARKUP, '').trim()
}

function charsPerLine(p: Project) {
  return p.aspect === '9:16' ? 20 : p.aspect === '1:1' ? 28 : 40
}

function rowsPerBoard(p: Project, scene: Scene) {
  const tall = p.aspect === '9:16' ? 2 : p.aspect === '1:1' ? 1.3 : 1
  const base = scene.title || p.banner ? 5 : 6
  return Math.round(base * tall - (p.captions ? 1 : 0))
}

export function estimateBoards(p: Project, s: Scene): number {
  const cpl = charsPerLine(p)
  if (s.type === 'lines') return Math.max(1, Math.ceil(splitLines(s.lines).length / rowsPerBoard(p, s)))
  if (s.type === 'story') {
    const perBoard = cpl * 1.55 * (rowsPerBoard(p, s) + 3)
    return Math.max(1, Math.ceil(s.text.length / perBoard))
  }
  if (s.type === 'quote') return Math.max(1, Math.ceil(s.text.length / (cpl * 1.2 * 5)))
  if (s.type === 'compare') {
    const rows = Math.max(splitLines(s.lines).length, splitLines(s.right).length) - 1
    return Math.max(1, Math.ceil(rows / (rowsPerBoard(p, s) + 1)))
  }
  return 1
}

export function sceneNotices(p: Project, s: Scene, hasImage: boolean): Notice[] {
  const out: Notice[] = []
  const cpl = charsPerLine(p)
  const boards = estimateBoards(p, s)
  if (boards > 1) {
    out.push({
      severity: 'warn',
      message: `Too much for one board. It will be split into about ${boards} boards, each with a "${s.title || 'Continued'} ${'{n}'}/${boards}" banner.`.replace(
        '{n}',
        'n',
      ),
    })
  }
  if (s.type === 'lines' || s.type === 'outro' || s.type === 'compare') {
    const long = [...splitLines(s.lines), ...splitLines(s.right)].filter(
      (l) => cleanLine(l).length > (s.type === 'compare' ? cpl / 2 : cpl),
    )
    if (long.length) {
      out.push({
        severity: 'warn',
        message: `${long.length} line${long.length > 1 ? 's are' : ' is'} long and will be written smaller. Split ${long.length > 1 ? 'them' : 'it'} into shorter lines for big, readable text.`,
      })
    }
  }
  if (s.type === 'title') {
    const t = s.text || splitLines(s.lines)[0] || ''
    if (t.length > cpl * 1.6) out.push({ severity: 'warn', message: 'Title is long; it will wrap onto 3 lines. Aim for under 6 words.' })
    if (!t.trim()) out.push({ severity: 'error', message: 'Write a title.' })
  }
  if ((s.type === 'story' || s.type === 'quote') && !s.text.trim())
    out.push({ severity: 'error', message: 'Write the text for this scene.' })
  if (s.type === 'lines' && splitLines(s.lines).length === 0)
    out.push({ severity: 'error', message: 'Add at least one line.' })
  if (s.type === 'compare' && (!splitLines(s.lines).length || !splitLines(s.right).length))
    out.push({ severity: 'error', message: 'Fill in both columns. The first line of each is its header.' })
  if ((s.type === 'image' || s.type === 'sketch') && !hasImage)
    out.push({ severity: 'error', message: 'Upload a picture for this scene.' })
  if (s.type === 'sketch' && splitLines(s.lines).length > 2)
    out.push({ severity: 'warn', message: 'More than 2 caption lines leaves little room for the drawing.' })
  if (s.title.length > 40) out.push({ severity: 'warn', message: 'Scene banner is long; keep it under 40 characters.' })
  if (!s.say.trim() && !p.noVoice)
    out.push({ severity: 'info', message: 'No narration written, so the voice will read the board text.' })
  return out
}

export function projectNotices(p: Project, missingImages: number): Notice[] {
  const out: Notice[] = []
  if (p.banner.trim().length > 40) out.push({ severity: 'warn', message: 'Main banner is long. It will wrap onto multiple lines so it stays readable on the board.' })
  if (p.scenes.length < 3) out.push({ severity: 'info', message: 'YouTube needs at least 3 chapters to show timestamps.' })
  if (missingImages) out.push({ severity: 'error', message: `${missingImages} picture scene${missingImages > 1 ? 's need' : ' needs'} an image.` })
  if (p.aspect === '9:16' && estimateSeconds(p) > 60)
    out.push({ severity: 'warn', message: 'Shorts must be under 60 seconds. This one is estimated longer.' })
  return out
}

export function estimateSeconds(p: Project) {
  let total = 0
  for (const s of p.scenes) {
    const boards = estimateBoards(p, s)
    const boardText = [s.text, s.lines, s.right, s.author].join(' ')
    const spoken = (s.say || boardText).split(/\s+/).filter(Boolean).length
    const speech = p.noVoice ? 0 : (spoken / 2.6) * (1 - p.rate / 100)
    const write = Math.min(14 * boards, Math.max(1.2, boardText.length * 0.055)) / p.drawSpeed
    const media = s.type === 'sketch' ? 4 : s.type === 'outro' ? 2 : 0
    total += (p.mode === 'then' ? speech + write : Math.max(speech, write)) + media + boards * (p.transitionSecs + 1) + s.hold
  }
  return Math.round(total)
}

export function formatTime(sec: number) {
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}
