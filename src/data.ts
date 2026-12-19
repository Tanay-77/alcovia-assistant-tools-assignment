import students from '../data/students.json' with { type: 'json' }
import parents from '../data/parents.json' with { type: 'json' }
import coaches from '../data/coaches.json' with { type: 'json' }
import logs from '../data/progress_logs.json' with { type: 'json' }
import roadmaps from '../data/roadmaps.json' with { type: 'json' }

export class ToolError extends Error {
  readonly code: 'forbidden' | 'invalid_request' | 'not_found' | 'needs_clarification'
  constructor(code: ToolError['code'], message: string) {
    super(message)
    this.code = code
  }
}

export function deny(): never {
  throw new ToolError(
    'forbidden',
    'Access denied. Check the caller and use list_students for permitted IDs.',
  )
}

export function scope(id: string, role: 'teen' | 'parent' | 'coach') {
  const ids =
    role === 'teen'
      ? [id]
      : role === 'parent'
        ? parents.find((p) => p.parent_id === id)?.student_ids
        : coaches.find((c) => c.coach_id === id)?.student_ids
  const visible = students.filter(
    (s) =>
      ids?.includes(s.student_id) &&
      (role === 'teen' || (role === 'parent' ? s.parent_ids.includes(id) : s.coach_id === id)),
  )
  if (!visible.length) deny()

  return {
    role,
    student: (key: string) => visible.find((s) => s.student_id === key) ?? deny(),
    list(name = '') {
      if (name && !/\p{L}/u.test(name)) return []
      const normalize = (value: string) => value.toLowerCase().replace(/['’]/g, '').replace(/\s+/g, ' ')
      const filter = normalize(name)
      return visible
        .filter((s) => normalize(s.name).includes(filter))
        .map(({ student_id, name, grade, coach_id, status }) => ({
          student_id,
          name: name.trim(),
          grade,
          coach_id,
          status,
        }))
    },
  }
}

export function roadmap(id: string) {
  const record = roadmaps.find((r) => r.student_id === id)
  if (!record) throw new ToolError('not_found', 'No roadmap recorded for this student.')
  return record
}

const entries = logs
  .map(({ log_id, student_id, date, text }) => ({
    log_id,
    student_id: student_id.toUpperCase(),
    date: date.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, '$3-$2-$1'),
    text,
  }))
  .sort((a, b) => a.date.localeCompare(b.date))

export function progress(id: string, from = '0000-01-01', to = '9999-12-31') {
  if (from > to) throw new ToolError('invalid_request', 'from must be on or before to.')
  return entries.filter((e) => e.student_id === id && e.date >= from && e.date <= to)
}
