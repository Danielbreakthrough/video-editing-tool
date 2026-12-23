'use client'

import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { THEMES, TRANSITION_LABELS, TRANSITIONS, VOICES, type Project, type ThemeId } from '@/lib/studio-types'
import type { Studio } from '@/hooks/use-studio'
import { Field, FilePick, SelectField, SliderField, SwitchField } from './fields'

function ThemePicker({ value, onChange }: { value: ThemeId; onChange: (v: ThemeId) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-sm font-medium">Board theme</legend>
      <p className="text-xs leading-relaxed text-muted-foreground">Changes the board colors and handwriting style, so the look fits your topic and audience.</p>
      <div className="grid grid-cols-3 gap-2">
        {(Object.keys(THEMES) as ThemeId[]).map((id) => {
          const t = THEMES[id]
          return (
            <button
              key={id}
              type="button"
              aria-pressed={value === id}
              onClick={() => onChange(id)}
              className={cn(
                'flex flex-col overflow-hidden rounded-md border-2 text-left transition',
                value === id ? 'border-primary' : 'border-transparent hover:border-border',
              )}
            >
              <span className="flex h-12 flex-col items-center justify-center gap-1 font-hand text-base font-bold" style={{ background: `linear-gradient(${t.bgTop}, ${t.bgBot})`, color: t.ink }}>
                <span className="h-1.5 w-10 rounded-full" style={{ background: t.bannerBg }} />
                <span className="leading-none">
                  Abc <span style={{ color: t.accent }}>xyz</span>
                </span>
              </span>
              <span className="bg-muted px-1.5 py-1 text-xs">{t.label}</span>
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

export function ProjectSettings({ studio }: { studio: Studio }) {
  const { project: p, update, assets } = studio
  const bannerId = useId()
  const handleId = useId()
  const customVoiceId = useId()
  const set = <K extends keyof Project>(k: K) => (v: Project[K]) => update({ [k]: v } as Partial<Project>)
  const customVoice = !VOICES.some((v) => v.id === p.voice)

  return (
    <Tabs defaultValue="look" className="gap-4">
      <TabsList className="w-full">
        <TabsTrigger value="look">Look</TabsTrigger>
        <TabsTrigger value="motion">Motion</TabsTrigger>
        <TabsTrigger value="audio">Audio</TabsTrigger>
        <TabsTrigger value="youtube">YouTube</TabsTrigger>
      </TabsList>

      <TabsContent value="look" className="flex flex-col gap-5">
        <Field label="Main banner" htmlFor={bannerId} hint="A short overall topic or series name shown on every board. This is editable starter text; clear it if you do not want a banner.">
          <Input id={bannerId} value={p.banner} onChange={(e) => update({ banner: e.target.value })} placeholder="e.g. Product update, Travel diary, Episode 1" />
        </Field>
        <SelectField
          label="Banner style"
          value={p.bannerStyle}
          onChange={set('bannerStyle')}
          options={[
            { value: 'tag', label: 'Floating tag' },
            { value: 'ribbon', label: 'Full-width ribbon' },
            { value: 'marker', label: 'Highlighter marker' },
          ]}
          hint="Changes how the main banner looks, not its wording."
        />
        <ThemePicker value={p.theme} onChange={(id) => update({ theme: id, hand: THEMES[id].hand })} />
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label="Format"
            value={p.aspect}
            onChange={set('aspect')}
            options={[
              { value: '16:9', label: '16:9 YouTube' },
              { value: '9:16', label: '9:16 Shorts' },
              { value: '1:1', label: '1:1 Square' },
            ]}
            hint="Pick the shape that matches where you will publish: standard YouTube, vertical Shorts, or square feeds."
          />
          <SelectField
            label="Quality"
            value={p.quality}
            onChange={set('quality')}
            options={[
              { value: 'draft', label: 'Draft (fast)' },
              { value: '720p', label: '720p' },
              { value: '1080p', label: '1080p (slow)' },
            ]}
            hint="Higher resolution looks sharper but takes longer to render and creates a larger file."
          />
        </div>
        <SwitchField label="Drawing hand" hint="Shows a hand holding a pen as it writes text and draws uploaded Sketch scenes. Turn it off for a clean, hand-free animation." checked={p.hand} onChange={set('hand')} />
        <FilePick label="Custom hand image" accept="image/png" file={assets.hand} onChange={(f) => studio.setAsset('hand', f)} hint="Optional replacement for the animated hand. Use a transparent PNG with the pen tip at the top-left corner." />
      </TabsContent>

      <TabsContent value="motion" className="flex flex-col gap-5">
        <SelectField
          label="Scene transition"
          value={p.transition}
          onChange={set('transition')}
          options={[{ value: 'auto', label: TRANSITION_LABELS.auto }, ...TRANSITIONS.map((t) => ({ value: t, label: TRANSITION_LABELS[t] }))]}
          hint="Choose the default scene-to-scene effect. Individual scenes can override it."
        />
        <SliderField label="Transition length" value={p.transitionSecs} min={0.3} max={2.5} step={0.1} onChange={set('transitionSecs')} format={(v) => `${v.toFixed(1)}s`} hint="Longer transitions feel slower and add time to the finished video." />
        <SliderField label="Writing speed" value={p.drawSpeed} min={0.3} max={3} step={0.1} onChange={set('drawSpeed')} format={(v) => `${v.toFixed(1)}×`} hint="Controls how quickly text is written. Slower writing adds screen time; the render estimate updates as you edit." />
        <SelectField
          label="Default timing"
          value={p.mode}
          onChange={set('mode')}
          options={[
            { value: 'then', label: 'Write, then speak' },
            { value: 'together', label: 'Write while speaking' },
          ]}
          hint="Choose whether narration starts after the hand finishes writing or plays alongside it."
        />
      </TabsContent>

      <TabsContent value="audio" className="flex flex-col gap-5">
        <SwitchField label="Narration voice" hint="Turn on text-to-speech for the narration you write in each scene. Choose a voice below, or turn this off for a silent video." checked={!p.noVoice} onChange={(v) => update({ noVoice: !v })} />
        {!p.noVoice && (
          <>
            <SelectField
              label="Voice"
              value={customVoice ? 'custom' : p.voice}
              onChange={(v) => update({ voice: v === 'custom' ? 'en-US-GuyNeural ' : v })}
              options={[...VOICES.map((v) => ({ value: v.id, label: v.label })), { value: 'custom', label: 'Other voice ID…' }]}
              hint="Select the voice that will read each scene’s narration."
            />
            {customVoice && (
              <Field label="Custom voice ID" htmlFor={customVoiceId} hint="Enter a supported neural voice ID. This changes the sound of the narration.">
                <Input id={customVoiceId} value={p.voice.trim()} onChange={(e) => update({ voice: e.target.value })} placeholder="e.g. en-KE-ChilembaNeural" />
              </Field>
            )}
            <SliderField label="Speaking speed" value={p.rate} min={-50} max={50} step={5} onChange={set('rate')} format={(v) => `${v > 0 ? '+' : ''}${v}%`} hint="Adjusts how quickly the narrator speaks; it also affects estimated video length." />
            <SliderField label="Pitch" value={p.pitch} min={-30} max={30} step={2} onChange={set('pitch')} format={(v) => `${v > 0 ? '+' : ''}${v} Hz`} hint="Raises or lowers the voice tone without changing the selected voice." />
          </>
        )}
        <FilePick label="Background music" accept="audio/mpeg,audio/wav,audio/mp4,audio/ogg,.m4a" file={assets.music} onChange={(f) => studio.setAsset('music', f)} hint="Loops for the whole video and fades out at the end." />
        {assets.music && (
          <>
            <SliderField label="Music volume" value={p.musicVolume} min={0} max={1} step={0.05} onChange={set('musicVolume')} format={(v) => `${Math.round(v * 100)}%`} hint="Sets the background music level in the final video." />
            <SwitchField label="Duck music under voice" hint="Lowers the music automatically while the narrator speaks." checked={p.duck} onChange={set('duck')} />
          </>
        )}
        <SwitchField label="Sound effects" hint="Marker squeak, whoosh on transitions, pop on banners, click on subscribe." checked={p.sfx} onChange={set('sfx')} />
        {p.sfx && <SliderField label="Effects volume" value={p.sfxVolume} min={0} max={1.5} step={0.05} onChange={set('sfxVolume')} format={(v) => `${Math.round(v * 100)}%`} hint="Controls the loudness of marker, transition, and banner sounds." />}
      </TabsContent>

      <TabsContent value="youtube" className="flex flex-col gap-5">
        <SwitchField label="Burned-in captions" hint="Subtitles drawn on the video. An .srt file is always exported too." checked={p.captions} onChange={set('captions')} />
        <SwitchField label="Progress bar" hint="Thin bar along the bottom that keeps viewers watching." checked={p.progressBar} onChange={set('progressBar')} />
        <Field label="Channel handle watermark" htmlFor={handleId}>
          <Input id={handleId} value={p.handle} placeholder="@yourchannel" onChange={(e) => update({ handle: e.target.value })} />
          <p className="text-xs leading-relaxed text-muted-foreground">Adds your channel name to the video as a watermark. Leave blank to omit it.</p>
        </Field>
        <FilePick label="Logo watermark" accept="image/png,image/webp" file={assets.logo} onChange={(f) => studio.setAsset('logo', f)} hint="Optional channel logo displayed in a corner. A transparent PNG or WebP keeps the background clean." />
        {(p.handle || assets.logo) && (
            <SliderField label="Watermark opacity" value={p.watermarkOpacity} min={0.1} max={1} step={0.05} onChange={set('watermarkOpacity')} format={(v) => `${Math.round(v * 100)}%`} hint="Lower the opacity if the watermark competes with your board content." />
        )}
        <p className="rounded-md bg-muted p-3 text-xs leading-relaxed text-muted-foreground">
          Every render also gives you YouTube chapter timestamps (from scene banners) and a thumbnail image, ready to paste into your video description.
        </p>
      </TabsContent>
    </Tabs>
  )
}
