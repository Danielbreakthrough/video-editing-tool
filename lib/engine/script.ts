import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { loadImage } from '@napi-rs/canvas'
import { THEMES, TRANSITIONS, type Theme } from './core'
import type { Script, ScriptScene } from './layout'

export const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'])
export const CHARACTER_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp'])
export const AUDIO_EXT = new Set(['.mp3', '.wav', '.m4a', '.ogg'])
export const MAX_CHARACTER_FILE_BYTES = 10 * 1024 * 1024
export const MAX_CHARACTER_PIXELS = 20_000_000
export const SCENE_TYPES = new Set(['title', 'lines', 'story', 'quote', 'compare', 'image', 'sketch', 'outro'])
export const MODES = new Set(['together', 'then'])
export const ASPECTS = new Set(['16:9', '9:16', '1:1'])
export const QUALITIES = new Set(['draft', '720p', '1080p'])
export const BANNER_STYLES = new Set(['ribbon', 'tag', 'marker'])
export const MAX_SCENES = 60
export const MAX_TEXT = 4000

type FormFiles = Pick<FormData, 'get'>

function uploadExt(name: string) {
  return path.extname(name || '').toLowerCase()
}

async function saveUpload(
  file: File | null,
  dir: string,
  allowed: Set<string>,
  prefix: string,
  maxBytes?: number,
  verifyImage = false,
): Promise<string> {
  const ext = uploadExt(file?.name ?? '')
  if (!allowed.has(ext)) throw new Error(`File type ${ext || '(none)'} is not allowed`)
  const name = `${prefix}_${crypto.randomBytes(4).toString('hex')}${ext}`
  const full = path.join(dir, name)
  const buffer = Buffer.from(await file!.arrayBuffer())
  if (maxBytes && buffer.length > maxBytes) throw new Error(`File is larger than ${Math.floor(maxBytes / (1024 * 1024))} MB`)
  await fs.promises.writeFile(full, buffer)
  if (verifyImage) {
    try {
      const image = await loadImage(buffer)
      if (image.width * image.height > MAX_CHARACTER_PIXELS) {
        throw new Error('Image dimensions are too large (maximum 20 megapixels)')
      }
    } catch (err) {
      await fs.promises.unlink(full).catch(() => undefined)
      if (err instanceof Error && err.message.includes('megapixels')) throw err
      throw new Error('That file is not a valid image')
    }
  }
  return name
}

function num(v: unknown, lo: number, hi: number, fallback: number) {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.max(lo, Math.min(hi, n))
}

function textLines(v: unknown, limit = 30) {
  const raw = Array.isArray(v) ? v.map(String).join('\n') : String(v ?? '')
  return raw
    .split(/\r?\n/)
    .map((ln) => ln.trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, limit)
}

function getFile(files: FormFiles, name: string): File | null {
  const f = files.get(name)
  if (f && typeof f !== 'string' && (f as File).name) return f as File
  return null
}

export async function buildScript(
  project: Record<string, unknown>,
  files: FormFiles,
  dir: string,
): Promise<Script> {
  const scenesIn = project.scenes
  if (!Array.isArray(scenesIn) || !scenesIn.length) throw new Error('Add at least one scene')
  if (scenesIn.length > MAX_SCENES) throw new Error(`Too many scenes (max ${MAX_SCENES})`)
  const themeName = String(project.theme ?? 'whiteboard')
  const theme: Theme | undefined = THEMES[themeName]
  if (!theme) throw new Error('Unknown theme')
  const defaultTrans = String(project.transition ?? 'auto')
  if (defaultTrans !== 'auto' && !(TRANSITIONS as readonly string[]).includes(defaultTrans)) {
    throw new Error('Unknown transition')
  }
  const storyMode = !!project.storyMode
  const characterFiles = new Map<string, string>()
  const characters: Script['characters'] = []
  if (storyMode) {
    const characterRows = project.characters
    if (!Array.isArray(characterRows) || characterRows.length < 1 || characterRows.length > 3) {
      throw new Error('Cartoon stories need one to three characters')
    }
    if (![2, 5, 10, 15, 20, 30].includes(Number(project.durationMinutes))) {
      throw new Error('Choose a supported story runtime')
    }
    const names = new Set<string>()
    for (let i = 1; i <= characterRows.length; i++) {
      const character = characterRows[i - 1] as Record<string, unknown>
      if (!character || typeof character !== 'object') throw new Error(`Character ${i}: invalid character data`)
      const characterId = String(character.id ?? '')
      const name = String(character.name ?? '').trim().slice(0, 40)
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(characterId)) throw new Error(`Character ${i}: invalid character id`)
      if (!name || names.has(name.toLowerCase())) throw new Error('Character names must be present and unique')
      names.add(name.toLowerCase())
      const fsFile = getFile(files, `character_${characterId}`)
      if (!fsFile) throw new Error(`Character ${name}: upload an image`)
      let imageName: string
      try {
        imageName = await saveUpload(fsFile, dir, CHARACTER_EXT, `character${i}`, MAX_CHARACTER_FILE_BYTES, true)
      } catch (err) {
        throw new Error(`Character ${name}: ${(err as Error).message}`)
      }
      characterFiles.set(characterId, imageName)
      characters.push({
        id: characterId,
        name,
        notes: String(character.notes ?? '').trim().slice(0, 240),
        image: imageName,
      })
    }
  }

  const scenes: ScriptScene[] = []
  for (let i = 1; i <= scenesIn.length; i++) {
    const sc = scenesIn[i - 1] as Record<string, unknown>
    if (!sc || typeof sc !== 'object') throw new Error(`Scene ${i}: invalid scene data`)
    const kind = String(sc.type ?? 'lines')
    if (!SCENE_TYPES.has(kind)) throw new Error(`Scene ${i}: unknown type`)
    if (storyMode && kind !== 'story') throw new Error(`Scene ${i}: cartoon stories must use story scenes`)
    const out: ScriptScene = { type: kind }
    const text = String(sc.text ?? '').trim().slice(0, MAX_TEXT)
    if (storyMode) {
      const narration = String(sc.say ?? text ?? '').trim()
      const visualCue = String(sc.visualCue ?? '').trim().slice(0, 500)
      if (!narration || narration.length > MAX_TEXT) {
        throw new Error(`Scene ${i}: narration must be between 1 and ${MAX_TEXT} characters`)
      }
      if (!visualCue) throw new Error(`Scene ${i}: add a visual cue`)
      const stagingIn = sc.staging
      if (!Array.isArray(stagingIn) || stagingIn.length < 1 || stagingIn.length > 3) {
        throw new Error(`Scene ${i}: stage one to three characters`)
      }
      const stagedIds = new Set<string>()
      const staging: NonNullable<ScriptScene['staging']> = []
      for (const cueRaw of stagingIn) {
        const cue = cueRaw as Record<string, unknown>
        if (!cue || typeof cue !== 'object') throw new Error(`Scene ${i}: invalid character staging`)
        const characterId = String(cue.characterId ?? '')
        if (!characterFiles.has(characterId) || stagedIds.has(characterId)) {
          throw new Error(`Scene ${i}: staging references an unknown or repeated character`)
        }
        stagedIds.add(characterId)
        const position = ['left', 'center', 'right'].includes(String(cue.position)) ? String(cue.position) : 'center'
        const entrance = ['fade', 'slide-left', 'slide-right', 'pop'].includes(String(cue.entrance))
          ? String(cue.entrance)
          : 'fade'
        const exit = ['fade', 'slide-left', 'slide-right', 'none'].includes(String(cue.exit)) ? String(cue.exit) : 'fade'
        staging.push({
          character_id: characterId,
          image: characterFiles.get(characterId)!,
          action: String(cue.action ?? visualCue).trim().slice(0, 240),
          position,
          scale: num(cue.scale, 0.55, 1.25, 1),
          entrance,
          exit,
        })
      }
      out.say = narration
      out.text = narration
      out.visual_cue = visualCue
      out.staging = staging
    }
    const lines = textLines(sc.lines)
    // Story scenes are narrated from `say`; the editor leaves `text` empty for them.
    const bodyText = storyMode ? out.text ?? '' : text
    if ((kind === 'story' || kind === 'quote') && !bodyText) throw new Error(`Scene ${i}: write the text`)
    if (kind === 'lines' && !lines.length) throw new Error(`Scene ${i}: add at least one line of text`)
    if (kind === 'title' && !text && !lines.length) throw new Error(`Scene ${i}: write a title`)
    if (kind === 'compare' && !(lines.length && textLines(sc.right).length)) {
      throw new Error(`Scene ${i}: fill in both columns`)
    }
    if (text) out.text = text
    out.lines = lines
    if (kind === 'compare') out.right = textLines(sc.right)
    if (kind === 'quote') out.author = String(sc.author ?? '').trim().slice(0, 80)
    const title = String(sc.title ?? '').trim().slice(0, 60)
    if (title) out.title = title
    const say = String(sc.say ?? '').trim().slice(0, MAX_TEXT)
    if (say) out.say = say
    if (MODES.has(String(sc.mode))) out.mode = String(sc.mode)
    if ((TRANSITIONS as readonly string[]).includes(String(sc.transition))) out.transition = String(sc.transition)
    if (sc.zoom === 'in' || sc.zoom === 'out') out.zoom = sc.zoom
    if (sc.align === 'left' || sc.align === 'center') out.align = sc.align
    out.hold = num(sc.hold, 0, 20, 0)
    out.thumbnail = !!sc.thumbnail
    if (kind === 'image' || kind === 'sketch') {
      const key = String(sc.imageKey ?? '')
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(key)) throw new Error(`Scene ${i}: bad image key`)
      const file = getFile(files, `img_${key}`)
      if (!file) throw new Error(`Scene ${i}: upload a picture`)
      try {
        out.image = await saveUpload(file, dir, IMAGE_EXT, `scene${i}`)
      } catch (err) {
        throw new Error(`Scene ${i}: ${(err as Error).message}`)
      }
    }
    scenes.push(out)
  }

  const rate = Math.trunc(num(project.rate, -50, 50, 0))
  const pitch = Math.trunc(num(project.pitch, -30, 30, 0))
  const script: Script = {
    banner: String(project.banner ?? '').trim().slice(0, 80),
    story_mode: storyMode,
    duration_minutes: storyMode ? Number(project.durationMinutes) : null,
    characters,
    banner_style: BANNER_STYLES.has(String(project.bannerStyle)) ? String(project.bannerStyle) : 'ribbon',
    theme: themeName,
    aspect: ASPECTS.has(String(project.aspect)) ? String(project.aspect) : '16:9',
    quality: QUALITIES.has(String(project.quality)) ? String(project.quality) : '720p',
    mode: MODES.has(String(project.mode)) ? String(project.mode) : 'then',
    hand: project.hand === undefined ? theme.hand : !!project.hand,
    transition: defaultTrans,
    transition_secs: num(project.transitionSecs, 0.3, 2.5, 1),
    draw_speed: num(project.drawSpeed, 0.3, 3, 1),
    voice: String(project.voice ?? '').replace(/[^A-Za-z0-9-]/g, '') || 'en-US-GuyNeural',
    rate: `${rate >= 0 ? '+' : ''}${rate}%`,
    pitch: `${pitch >= 0 ? '+' : ''}${pitch}Hz`,
    music_volume: num(project.musicVolume, 0, 1, 0.15),
    duck: project.duck === undefined ? true : !!project.duck,
    sfx: !!project.sfx,
    sfx_volume: num(project.sfxVolume, 0, 1.5, 0.5),
    captions: project.captions === undefined ? storyMode : !!project.captions,
    progress_bar: !!project.progressBar,
    handle: String(project.handle ?? '').trim().slice(0, 40),
    watermark_opacity: num(project.watermarkOpacity, 0.1, 1, 0.8),
    scenes,
  }
  const extras: [string, string, Set<string>][] = [
    ['music', 'music', AUDIO_EXT],
    ['logo', 'logo', IMAGE_EXT],
    ['hand', 'hand', IMAGE_EXT],
  ]
  for (const [field, prefix, allowed] of extras) {
    const file = getFile(files, field)
    if (!file) continue
    const saved = await saveUpload(file, dir, allowed, prefix)
    if (field === 'hand') script.hand_image = saved
    else if (field === 'music') script.music = saved
    else if (field === 'logo') script.logo = saved
  }
  return script
}
