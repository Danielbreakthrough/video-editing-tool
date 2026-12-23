'use client'

import { useId, useRef, type ReactNode } from 'react'
import { AlertTriangle, Info, OctagonX, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import type { Notice } from '@/lib/studio-estimate'
import { cn } from '@/lib/utils'

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function SelectField<T extends string>({
  label,
  value,
  onChange,
  options,
  hint,
}: {
  label: string
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  hint?: ReactNode
}) {
  const id = useId()
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <Select items={options} value={value} onValueChange={(v) => v !== null && onChange(v as T)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

export function SliderField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  format,
  hint,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  step: number
  format?: (v: number) => string
  hint?: ReactNode
}) {
  const hintId = useId()
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums text-muted-foreground">{format ? format(value) : value}</span>
      </div>
      <Slider
        value={value}
        min={min}
        max={max}
        step={step}
        aria-label={label}
        aria-describedby={hint ? hintId : undefined}
        onValueChange={(v) => onChange(Array.isArray(v) ? v[0] : (v as number))}
      />
      {hint && <p id={hintId} className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function SwitchField({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex flex-col gap-0.5">
        <Label htmlFor={id}>{label}</Label>
        {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

export function FilePick({
  label,
  accept,
  file,
  onChange,
  hint,
}: {
  label: string
  accept: string
  file?: Blob
  onChange: (f: File | null) => void
  hint?: string
}) {
  const ref = useRef<HTMLInputElement>(null)
  const name = (file as File | undefined)?.name
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => ref.current?.click()}>
          <Upload aria-hidden />
          {file ? 'Replace' : 'Choose file'}
        </Button>
        {file && (
          <>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{name || 'Selected file'}</span>
            <Button type="button" variant="ghost" size="icon-xs" onClick={() => onChange(null)} aria-label={`Remove ${label}`}>
              <X />
            </Button>
          </>
        )}
      </div>
      <input
        ref={ref}
        type="file"
        accept={accept}
        className="sr-only"
        tabIndex={-1}
        aria-label={label}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onChange(f)
          e.target.value = ''
        }}
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function NoticeList({ notices }: { notices: Notice[] }) {
  if (!notices.length) return null
  return (
    <ul className="flex flex-col gap-1.5" aria-live="polite">
      {notices.map((n, i) => {
        const Icon = n.severity === 'error' ? OctagonX : n.severity === 'warn' ? AlertTriangle : Info
        return (
          <li
            key={i}
            className={cn(
              'flex gap-2 rounded-md border px-3 py-2 text-sm leading-relaxed',
              n.severity === 'error' && 'border-destructive/30 bg-destructive/5 text-destructive',
              n.severity === 'warn' && 'border-marker/30 bg-marker/5 text-foreground',
              n.severity === 'info' && 'bg-muted text-muted-foreground',
            )}
          >
            <Icon className={cn('mt-0.5 size-4 shrink-0', n.severity === 'warn' && 'text-marker')} aria-hidden />
            <span>{n.message}</span>
          </li>
        )
      })}
    </ul>
  )
}
