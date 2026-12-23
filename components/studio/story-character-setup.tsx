'use client'

import { useEffect, useMemo, useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { Field, FilePick } from '@/components/studio/fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { Assets } from '@/lib/studio-api'
import { uid, type Character } from '@/lib/studio-types'

const MAX_CHARACTER_IMAGE_BYTES = 10 * 1024 * 1024
const ACCEPTED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])

export function StoryCharacterSetup({
  characters,
  assets,
  onCharactersChange,
  onImageChange,
  onBack,
  onContinue,
}: {
  characters: Character[]
  assets: Assets
  onCharactersChange: (characters: Character[]) => void
  onImageChange: (id: string, image: File | null) => void
  onBack: () => void
  onContinue: () => void
}) {
  const [uploadError, setUploadError] = useState('')
  const imageUrls = useMemo(() => Object.fromEntries(
    Object.entries(assets.characters).map(([id, image]) => [id, URL.createObjectURL(image)]),
  ), [assets.characters])

  useEffect(() => () => Object.values(imageUrls).forEach((url) => URL.revokeObjectURL(url)), [imageUrls])

  const ready = characters.length >= 1
    && characters.every((character) => character.name.trim() && assets.characters[character.id])

  const addCharacter = () => {
    if (characters.length >= 3) return
    onCharactersChange([...characters, { id: uid(), name: '', notes: '' }])
    setUploadError('')
  }

  const removeCharacter = (id: string) => {
    onImageChange(id, null)
    onCharactersChange(characters.filter((character) => character.id !== id))
  }

  const updateCharacter = (id: string, patch: Partial<Character>) => {
    onCharactersChange(characters.map((character) => character.id === id ? { ...character, ...patch } : character))
  }

  return (
    <section aria-labelledby="character-setup-heading" className="flex flex-col gap-6 rounded-2xl border bg-card p-5 shadow-sm md:p-8">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-marker">Cast your story</p>
        <h2 id="character-setup-heading" className="text-balance text-2xl font-semibold tracking-tight md:text-3xl">Bring in the characters</h2>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">Upload one to three PNG, JPEG, or WebP images. Transparent PNGs work best; your art stays in this browser until you send it to the render server.</p>
      </div>

      <div className="flex flex-col gap-4">
        {characters.map((character, index) => (
          <article key={character.id} className="grid gap-4 rounded-xl border bg-background p-4 md:grid-cols-[minmax(0,1fr)_12rem]">
            <div className="flex min-w-0 flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold">Character {index + 1}</p>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${character.name || `character ${index + 1}`}`} onClick={() => removeCharacter(character.id)}>
                  <Trash2 aria-hidden />
                </Button>
              </div>
              <Field label="Character name" htmlFor={`character-name-${character.id}`}>
                <Input id={`character-name-${character.id}`} value={character.name} maxLength={40} placeholder="Milo" onChange={(event) => updateCharacter(character.id, { name: event.target.value })} />
              </Field>
              <Field label="Character notes" htmlFor={`character-notes-${character.id}`} hint="A few words help the script keep their personality consistent.">
                <Textarea id={`character-notes-${character.id}`} value={character.notes} maxLength={240} rows={2} placeholder="A cautious, kind-hearted fox who collects shiny buttons." onChange={(event) => updateCharacter(character.id, { notes: event.target.value })} />
              </Field>
              <FilePick
                label={`Image for ${character.name || `character ${index + 1}`}`}
                accept="image/png,image/jpeg,image/webp"
                file={assets.characters[character.id]}
                onChange={(file) => {
                  if (file && !ACCEPTED_IMAGE_TYPES.has(file.type)) {
                    setUploadError('Choose a PNG, JPEG, or WebP image.')
                    return
                  }
                  if (file && file.size > MAX_CHARACTER_IMAGE_BYTES) {
                    setUploadError('Each character image must be 10 MB or smaller.')
                    return
                  }
                  setUploadError('')
                  onImageChange(character.id, file)
                }}
                hint="Up to 10 MB. A single image gets 2D sprite and camera movement; it does not create separated limbs, facial animation, or AI lip-sync."
              />
            </div>
            <div className="flex min-h-40 items-center justify-center overflow-hidden rounded-lg border border-dashed bg-muted/50">
              {imageUrls[character.id] ? (
                <img src={imageUrls[character.id]} alt={`${character.name || 'Character'} upload preview`} className="max-h-56 w-full object-contain" />
              ) : (
                <div className="flex flex-col items-center gap-2 px-4 text-center text-sm text-muted-foreground">
                  <ImagePlus className="size-6" aria-hidden />
                  <span>Character art preview</span>
                </div>
              )}
            </div>
          </article>
        ))}

        {characters.length < 3 && (
          <Button type="button" variant="outline" className="self-start" onClick={addCharacter}>
            <ImagePlus data-icon="inline-start" aria-hidden />
            Add a character
          </Button>
        )}
        {uploadError && <p role="alert" className="text-sm text-destructive">{uploadError}</p>}
        <p className="text-xs leading-relaxed text-muted-foreground">Character images are not sent to Gemini. They are uploaded only when you start a render.</p>
      </div>

      <div className="flex flex-col gap-3 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="outline" onClick={onBack}>Back</Button>
        <Button type="button" size="lg" onClick={onContinue} disabled={!ready}>Review script <span aria-hidden>→</span></Button>
      </div>
    </section>
  )
}
