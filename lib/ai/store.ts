import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { AiJob } from './types'

export const AI_JOBS_ROOT = path.join(os.tmpdir(), 'whiteboard-studio-ai-jobs')
const JOB_TTL_MS = 24 * 3600 * 1000
const STEP_LOCK_TTL_MS = 120_000

export function isValidAiJobId(id: string) {
  return /^[a-f0-9]{12}$/.test(id)
}

export function newAiJobId() {
  return crypto.randomBytes(6).toString('hex')
}

export function newAiItemId() {
  return crypto.randomBytes(5).toString('hex')
}

export function isValidAiItemId(id: string) {
  return /^[A-Za-z0-9_-]{1,64}$/.test(id)
}

export function aiJobDir(id: string) {
  return path.join(AI_JOBS_ROOT, id)
}

export function aiJobFilesDir(id: string) {
  return path.join(aiJobDir(id), 'files')
}

function jobPath(id: string) {
  return path.join(aiJobDir(id), 'job.json')
}

function lockPath(id: string) {
  return path.join(aiJobDir(id), 'step.lock')
}

function cancelFlagPath(id: string) {
  return path.join(aiJobDir(id), 'cancel')
}

// One execution may advance a generation job at a time, mirroring the render queue.
export function acquireAiStepLock(id: string): boolean {
  const file = lockPath(id)
  try {
    fs.mkdirSync(aiJobDir(id), { recursive: true })
  } catch {
    return false
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(file, 'wx')
      fs.writeSync(fd, String(Date.now()))
      fs.closeSync(fd)
      return true
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') return true
      try {
        const st = fs.statSync(file)
        if (Date.now() - st.mtimeMs > STEP_LOCK_TTL_MS) {
          fs.unlinkSync(file)
          continue
        }
      } catch {
        continue
      }
      return false
    }
  }
  return false
}

export function releaseAiStepLock(id: string) {
  try {
    fs.unlinkSync(lockPath(id))
  } catch {
    // Already released or the job folder was cleaned up.
  }
}

export function isAiCancelRequested(id: string) {
  try {
    return fs.existsSync(cancelFlagPath(id))
  } catch {
    return false
  }
}

export async function requestAiCancel(id: string) {
  try {
    fs.mkdirSync(aiJobDir(id), { recursive: true })
    fs.writeFileSync(cancelFlagPath(id), '1')
  } catch {
    // The job state still reports cancellation if the folder disappeared.
  }
}

export function clearAiCancelFlag(id: string) {
  try {
    fs.unlinkSync(cancelFlagPath(id))
  } catch {
    // No cancel flag to clear.
  }
}

export async function writeAiJob(job: AiJob, bump = true) {
  fs.mkdirSync(aiJobDir(job.id), { recursive: true })
  job.updated = Date.now()
  if (bump) job.version = (job.version ?? 0) + 1
  const file = jobPath(job.id)
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  await fsp.writeFile(tmp, JSON.stringify(job, null, 2), 'utf8')
  await fsp.rename(tmp, file)
}

export async function readAiJob(id: string): Promise<AiJob | null> {
  try {
    const raw = await fsp.readFile(jobPath(id), 'utf8')
    return JSON.parse(raw) as AiJob
  } catch {
    return null
  }
}

export async function cleanOldAiJobs() {
  fs.mkdirSync(AI_JOBS_ROOT, { recursive: true })
  const now = Date.now()
  let entries: fs.Dirent[] = []
  try {
    entries = await fsp.readdir(AI_JOBS_ROOT, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const full = path.join(AI_JOBS_ROOT, entry.name)
    try {
      const st = await fsp.stat(full)
      if (now - st.mtimeMs > JOB_TTL_MS) await fsp.rm(full, { recursive: true, force: true })
    } catch {
      // Another cleanup or request may have removed it.
    }
  }
}
