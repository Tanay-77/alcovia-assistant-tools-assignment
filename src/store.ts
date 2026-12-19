import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import meta from '../data/meta.json' with { type: 'json' }
import original from '../data/sessions.json' with { type: 'json' }
import { deny, ToolError, type scope } from './data.ts'

type Session = (typeof original)[number]
const now = Date.parse(meta.now)
const hour = 3600000
const breakStart = Date.parse('2026-12-30T00:00:00+05:30')
const breakEnd = Date.parse('2027-01-04T00:00:00+05:30')
const start = (s: Session) => Date.parse(s.start)
const duration = (s: Session) => s.duration_min * 60000

function present(s: Session) {
  const { session_id, student_id, type, mentor_name, start, duration_min, status } = s
  return {
    session_id,
    student_id,
    type,
    mentor_name,
    start,
    duration_min,
    status,
    summary: s.summary_for_family || null,
  }
}

function reject(message: string): never {
  throw new ToolError('invalid_request', message)
}

function initial() {
  return new Map(original.map((s) => [s.session_id, { ...s }]))
}

export function store(path: string) {
  let sessions = initial()
  const counts = new Map<string, number>()

  function applyMove(id: string, time: string) {
    // Older logs may contain the untrimmed request ID.
    const session = sessions.get(id.trim())
    if (!session) throw new Error('Unknown session in action log')
    session.start = time
    counts.set(session.student_id, (counts.get(session.student_id) ?? 0) + 1)
  }

  // All requests occur in the same month under the fixed clock.
  if (existsSync(path)) {
    for (const line of readFileSync(path, 'utf8').split('\n').filter(Boolean)) {
      const event = JSON.parse(line)
      if (event.tool === 'reschedule_session') applyMove(event.args.session_id, event.args.new_datetime)
    }
  }

  return {
    reset() {
      writeFileSync(path, '')
      sessions = initial()
      counts.clear()
    },
    record(event: object) {
      appendFileSync(path, JSON.stringify({ timestamp: meta.now, ...event }) + '\n')
    },
    list(id: string, status?: 'past' | 'upcoming') {
      return [...sessions.values()]
        .filter(
          (s) =>
            s.student_id === id &&
            (!status ||
              (status === 'past' ? start(s) < now : start(s) > now && s.status === 'scheduled')),
        )
        .sort((a, b) => start(a) - start(b))
        .map(present)
    },
    move(user: ReturnType<typeof scope>, id: string, time: string, log: (data: object) => void) {
      const current = sessions.get(id)
      if (!current) deny()
      const student = user.student(current.student_id)
      if (student.status !== 'active') reject('Student is not active.')
      if (current.status !== 'scheduled' || start(current) <= now)
        reject('Only upcoming sessions can move.')
      if (start(current) - now < 12 * hour) reject('At least 12 hours of notice required.')
      if ((counts.get(student.student_id) ?? 0) >= 3) reject('Monthly reschedule limit reached.')

      const next = Date.parse(time)
      const end = next + duration(current)
      if (!Number.isFinite(next) || next <= now || next === start(current))
        reject('Choose a different future time.')
      if (next < breakEnd && end > breakStart) reject('No sessions during winter break.')
      for (const s of sessions.values()) {
        if (s === current || s.status === 'cancelled') continue
        if (s.student_id !== current.student_id && s.mentor_id !== current.mentor_id) continue
        if (next < start(s) + duration(s) && end > start(s))
          reject('Time unavailable. Choose another slot.')
      }
      const data = { session: present({ ...current, start: time }) }
      log(data)
      applyMove(id, time)
      return data
    },
  }
}
