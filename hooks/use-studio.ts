'use client'

import { del, get, set } from 'idb-keyval'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Assets } from '@/lib/studio-api'
import { defaultProject, newScene, uid, type Project, type Scene, type SceneType } from '@/lib/studio-types'

const PROJECT_KEY = 'wbs-project-v2'
const ASSETS_KEY = 'wbs-assets-v2'

export function useStudio() {
  const [project, setProject] = useState<Project>(defaultProject)
  const [assets, setAssets] = useState<Assets>({ images: {}, characters: {} })
  const [selectedId, setSelectedId] = useState<string>('')
  const [loaded, setLoaded] = useState(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let active = true
    Promise.all([get<Project>(PROJECT_KEY), get<Assets>(ASSETS_KEY)])
      .then(([p, a]) => {
        if (!active) return
        if (p?.scenes?.length) setProject({ ...defaultProject(), ...p })
        if (a) setAssets({ ...a, images: a.images ?? {}, characters: a.characters ?? {} })
      })
      .catch(() => {})
      .finally(() => active && setLoaded(true))
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!loaded) return
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      set(PROJECT_KEY, project).catch(() => {})
    }, 400)
  }, [project, loaded])

  useEffect(() => {
    if (loaded) set(ASSETS_KEY, assets).catch(() => {})
  }, [assets, loaded])

  const selected = project.scenes.find((s) => s.id === selectedId) ?? project.scenes[0]

  const update = useCallback((patch: Partial<Project>) => setProject((p) => ({ ...p, ...patch })), [])

  const updateScene = useCallback((id: string, patch: Partial<Scene>) => {
    setProject((p) => ({
      ...p,
      scenes: p.scenes.map((s) =>
        s.id === id ? { ...s, ...patch } : patch.thumbnail ? { ...s, thumbnail: false } : s,
      ),
    }))
  }, [])

  const addScene = useCallback((type: SceneType, afterId?: string) => {
    const scene = newScene(type, type === 'image' || type === 'sketch' ? { imageKey: uid() } : {})
    setProject((p) => {
      const idx = afterId ? p.scenes.findIndex((s) => s.id === afterId) : p.scenes.length - 1
      const scenes = [...p.scenes]
      scenes.splice(idx + 1, 0, scene)
      return { ...p, scenes }
    })
    setSelectedId(scene.id)
  }, [])

  const duplicateScene = useCallback(
    (id: string) => {
      const src = project.scenes.find((s) => s.id === id)
      if (!src) return
      const copy: Scene = { ...src, id: uid(), thumbnail: false, imageKey: src.imageKey ? uid() : undefined }
      if (src.imageKey && copy.imageKey && assets.images[src.imageKey]) {
        const key = copy.imageKey
        setAssets((a) => ({ ...a, images: { ...a.images, [key]: a.images[src.imageKey!] } }))
      }
      setProject((p) => {
        const idx = p.scenes.findIndex((s) => s.id === id)
        const scenes = [...p.scenes]
        scenes.splice(idx + 1, 0, copy)
        return { ...p, scenes }
      })
      setSelectedId(copy.id)
    },
    [project.scenes, assets.images],
  )

  const removeScene = useCallback((id: string) => {
    setProject((p) => {
      if (p.scenes.length <= 1) return p
      const idx = p.scenes.findIndex((s) => s.id === id)
      const scenes = p.scenes.filter((s) => s.id !== id)
      setSelectedId(scenes[Math.max(0, idx - 1)].id)
      return { ...p, scenes }
    })
  }, [])

  const moveScene = useCallback((id: string, dir: -1 | 1) => {
    setProject((p) => {
      const idx = p.scenes.findIndex((s) => s.id === id)
      const to = idx + dir
      if (to < 0 || to >= p.scenes.length) return p
      const scenes = [...p.scenes]
      ;[scenes[idx], scenes[to]] = [scenes[to], scenes[idx]]
      return { ...p, scenes }
    })
  }, [])

  const setImage = useCallback((key: string, blob: Blob | null) => {
    setAssets((a) => {
      const images = { ...a.images }
      if (blob) images[key] = blob
      else delete images[key]
      return { ...a, images }
    })
  }, [])

  const setCharacterImage = useCallback((id: string, blob: Blob | null) => {
    setAssets((a) => {
      const characters = { ...a.characters }
      if (blob) characters[id] = blob
      else delete characters[id]
      return { ...a, characters }
    })
  }, [])

  const setAsset = useCallback((name: 'music' | 'logo' | 'hand', blob: Blob | null) => {
    setAssets((a) => ({ ...a, [name]: blob ?? undefined }))
  }, [])

  const replaceProject = useCallback((p: Partial<Project> & { scenes: Scene[] }, keepAssets = false) => {
    const next = { ...defaultProject(), ...p }
    setProject(next)
    setSelectedId(next.scenes[0]?.id ?? '')
    if (!keepAssets) setAssets({ images: {}, characters: {} })
  }, [])

  const reset = useCallback(() => {
    del(PROJECT_KEY).catch(() => {})
    del(ASSETS_KEY).catch(() => {})
    replaceProject(defaultProject())
  }, [replaceProject])

  return {
    project,
    assets,
    selected,
    loaded,
    select: setSelectedId,
    update,
    updateScene,
    addScene,
    duplicateScene,
    removeScene,
    moveScene,
    setImage,
    setCharacterImage,
    setAsset,
    replaceProject,
    reset,
  }
}

export type Studio = ReturnType<typeof useStudio>
