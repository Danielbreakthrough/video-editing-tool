'use client'

import { useCallback, useEffect, useState } from 'react'
import useSWR from 'swr'
import { IMAGE_PROVIDER, isAiProvider, type AiConfig, type AiProvider, type AiSettings } from '@/lib/ai/types'
import { fetchAiConfig, type Connection } from '@/lib/studio-api'

const STORAGE_KEY = 'wbs-ai-settings-v1'

export interface AiState {
  settings: AiSettings
  setProvider: (kind: 'text' | 'image', provider: AiProvider) => void
  config: AiConfig | undefined
  configError: Error | undefined
  configLoading: boolean
  refreshConfig: () => void
}

export function useAiSettings(connection: Connection): AiState {
  const { data, error, isLoading, mutate } = useSWR<AiConfig>(
    ['ai-config', connection.url],
    () => fetchAiConfig(connection),
    { revalidateOnFocus: true, shouldRetryOnError: true },
  )
  const [settings, setSettings] = useState<AiSettings>({ text: 'cloudflare', image: IMAGE_PROVIDER })
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AiSettings> | null
        setSettings({
          text: isAiProvider(parsed?.text) ? parsed.text : 'cloudflare',
          // Older builds could save OpenRouter for images; images always stay on Workers AI.
          image: IMAGE_PROVIDER,
        })
      }
    } catch {
      // Fall back to Cloudflare when saved settings are unavailable.
    }
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (!loaded) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch {
      // Saving a UI preference is best-effort.
    }
  }, [settings, loaded])

  const setProvider = useCallback((kind: 'text' | 'image', provider: AiProvider) => {
    if (kind === 'image') return
    if (!isAiProvider(provider)) return
    setSettings((prev) => ({ ...prev, [kind]: provider }))
  }, [])

  const refreshConfig = useCallback(() => {
    void mutate()
  }, [mutate])

  return {
    settings,
    setProvider,
    config: data,
    configError: error as Error | undefined,
    configLoading: isLoading,
    refreshConfig,
  }
}
