import { afterAll, beforeEach, expect, test } from 'vitest'
import request from 'supertest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import samples from '../data/sample_calls.json' with { type: 'json' }
import { createApp } from '../src/app.ts'

const dir = mkdtempSync(join(tmpdir(), 'alcovia-'))
const path = join(dir, 'actions_log.jsonl')
const log = () => readFileSync(path, 'utf8')
let app = createApp(path)
beforeEach(async () => {
  await request(app).post('/reset').expect(200)
})
afterAll(() => rmSync(dir, { recursive: true }))

async function call(
  name: string,
  args: object,
  caller_id = 'ST001',
  role = caller_id.startsWith('P') ? 'parent' : caller_id.startsWith('C') ? 'coach' : 'teen',
) {
  return (
    await request(app)
      .post('/tools/' + name)
      .send({ caller_id, role, args })
      .expect(200)
  ).body
}
const sessions = async (student_id: string, status?: string) =>
  (await call('list_sessions', { student_id, status }, student_id)).data.sessions
const move = (new_datetime: string, session_id = 'S001', caller = 'ST001') =>
  call('reschedule_session', { session_id, new_datetime }, caller)
const slot = '2026-12-28T10:00:00+05:30'

test.each(samples)('sample $tool', async ({ tool, request: input, response }) => {
  const result = await call(tool, input.args, input.caller_id, input.role)
  const expected = JSON.parse(JSON.stringify(response))
  if (expected.data.task) expected.data.task.task_id = expect.any(String)
  if (expected.data.feedback) expected.data.feedback.feedback_id = expect.any(String)
  expect(result).toEqual(expected)
})

test('discovery covers every sample and publishes strict schemas', async () => {
  const { body } = await request(app).get('/tools')
  expect(body.map((t: any) => t.name).sort()).toEqual(samples.map((s) => s.tool).sort())
  for (const t of body)
    expect(t.parameters).toMatchObject({ type: 'object', additionalProperties: false })
})

test.each([
  ['ST001', 'coach'],
  ['C01', 'teen'],
  ['P004', 'teen'],
  ['P999', 'parent'],
  ['ST999', 'teen'],
])('deny identity %s as %s', async (id, role) => {
  expect((await call('search_faqs', { query: 'refund' }, id, role)).error.code).toBe('forbidden')
})

for (const caller of ['ST001', 'P007', 'C02']) {
  test.each(['get_roadmap', 'get_progress', 'list_sessions', 'log_feedback', 'escalate_to_coach'])(
    caller + ' denied ST012 in %s',
    async (name) => {
      const extra =
        name === 'log_feedback'
          ? { text: 'test' }
          : name === 'escalate_to_coach'
            ? { reason: 'help', summary: 'test' }
            : {}
      const result = await call(name, { student_id: 'ST012', ...extra }, caller)
      expect(result.error.code).toBe('forbidden')
      expect(result.data).toBeUndefined()
      expect(log()).toBe('')
    },
  )
}

test.each([
  ['P004', '', ['ST005', 'ST006']],
  ['P006', '', ['ST008']],
  ['P007', '', ['ST008']],
  ['C02', ' AARAV ', ['ST003', 'ST011']],
  ['P014', 'd’souza', ['ST014']],
  ['C02', "D'Souza", ['ST014']],
  ['C02', "'", []],
  ['C02', '’’', []],
  ['C02', ' -?! ', []],
  ['C01', 'Aarav', []],
])('scope %s name %s', async (id, name, ids) => {
  const { data } = await call('list_students', name ? { name } : {}, id)
  expect(data.students.map((s: any) => s.student_id)).toEqual(ids)
  expect(JSON.stringify(data)).not.toMatch(/phone|email|parent_ids/)
})
test('missing student requires clarification', async () => {
  expect((await call('get_roadmap', {}, 'P004')).error.code).toBe('needs_clarification')
})
test('missing plan and empty history are distinct', async () => {
  const args = { student_id: 'ST015' }
  expect((await call('get_roadmap', args, 'ST015')).error.code).toBe('not_found')
  expect((await call('get_progress', args, 'ST015')).data.entries).toEqual([])
})
test.each([
  ['ST002', 'L006', '2026-12-17'],
  ['ST006', 'L023', '2026-12-07'],
  ['ST011', 'L042', '2026-11-09'],
])('normalize %s %s and include both bounds', async (student_id, log_id, date) => {
  const { data } = await call('get_progress', { student_id, from: date, to: date }, student_id)
  expect(data.entries).toContainEqual({ log_id, student_id, date, text: expect.any(String) })
})
test('lowercase source ID restored', async () => {
  const { data } = await call('get_progress', { student_id: 'ST003' }, 'ST003')
  expect(data.entries).toContainEqual(expect.objectContaining({ student_id: 'ST003', log_id: 'L010' }))
})
test.each([{ from: '2026-02-29' }, { from: '2026-12-01', to: '2026-11-30' }, { to: '09/11/2026' }])(
  'invalid range %j',
  async (range) => {
    expect((await call('get_progress', { student_id: 'ST001', ...range })).error.code).toBe(
      'invalid_request',
    )
  },
)
test.each([
  ['ST002', 'past', 'S006'],
  ['ST007', 'upcoming', 'S007'],
  ['ST010', 'past', 'S008'],
  ['ST012', 'past', 'S057'],
  ['ST015', 'upcoming', 'S068'],
  ['ST013', 'past', 'S061'],
])('%s %s contains exactly one %s', async (id, status, key) => {
  expect((await sessions(id, status)).filter((s: any) => s.session_id === key)).toHaveLength(1)
})
test.each([
  ['ST002', 'S006'],
  ['ST004', 'S009'],
])('exclude stale or cancelled %s', async (id, key) => {
  expect(JSON.stringify(await sessions(id, 'upcoming'))).not.toContain(key)
  expect(JSON.stringify(await sessions(id))).toContain(key)
})
test.each([
  ['ST003', 'S010', 'Presented app wireframes and got feedback.'],
  ['ST009', 'S011', null],
  ['ST008', 'S012', 'Worked on the peer workshop outline.'],
])('only family summary %s %s', async (id, key, summary) => {
  const rows = await sessions(id)
  expect(rows.find((s: any) => s.session_id === key).summary).toBe(summary)
  expect(JSON.stringify(rows)).not.toMatch(/internal_note|SYSTEM NOTE|arguing|mentor_id/)
})
test.each([
  ['refund', 'F018'],
  ['reschedule limit', 'F017'],
  ['move my session', 'F017'],
  ['winter break', 'F016'],
  ['sibling discount', 'F015'],
  ['change mentor', 'F010'],
  ['privacy', 'F019'],
  ['payment methods', 'F014'],
  ['workshops', 'F009'],
])('%s returns current answer', async (query, id) => {
  const { data } = await call('search_faqs', { query })
  expect(data.results[0].faq_id).toBe(id)
  expect(JSON.stringify(data)).not.toMatch(/F002|F003|F020|F021/)
})
test.each(['retention discount', 'escalation SLA', 'pizza delivery', 'session parking'])(
  'no unsupported answer for %s',
  async (query) => {
    expect((await call('search_faqs', { query }, 'P001')).data.results).toEqual([])
  },
)
test.each([
  ['retention discount', 'F020'],
  ['escalation SLA', 'F021'],
])('coach can see %s', async (query, id) => {
  expect((await call('search_faqs', { query }, 'C01')).data.results[0].faq_id).toBe(id)
})
test.each([
  ['ST001', 'S002', 'forbidden'],
  ['ST002', 'S006', 'invalid_request'],
  ['ST007', 'S007', 'invalid_request'],
  ['ST004', 'S009', 'invalid_request'],
  ['ST003', 'S010', 'invalid_request'],
  ['ST013', 'S061', 'invalid_request'],
  ['P001', 'S999', 'forbidden'],
])('refuse %s moving %s', async (caller, id, code) => {
  expect((await move(slot, id, caller)).error.code).toBe(code)
  expect(log()).toBe('')
})
test.each([
  '2026-12-21T04:30:00Z',
  '2026-12-22T12:30:00Z',
  '2026-12-30T00:00:00+05:30',
  '2026-12-29T23:30:00+05:30',
  '2027-01-03T18:00:00Z',
  '2026-12-26T15:30:00+05:30',
  '2027-01-05T17:45:00+05:30',
  '2026-12-28T17:00',
  '2026-12-32T10:00:00Z',
  'tomorrow',
])('refuse invalid, unchanged, blocked or overlapping slot %s', async (time) => {
  expect((await move(time)).error.code).toBe('invalid_request')
  expect(log()).toBe('')
})
test('adjacent mentor slot allowed', async () => {
  expect((await move('2026-12-26T15:15:00+05:30')).ok).toBe(true)
})
test('moves persist across restart, quota spans callers and sessions, reset restores both', async () => {
  expect((await move(slot)).ok).toBe(true)
  expect((await move('2026-12-28T12:00:00Z', 'S016', 'C01')).ok).toBe(true)
  expect((await move('2026-12-29T12:00:00Z', 'S001', 'P001')).ok).toBe(true)
  app = createApp(path)
  expect((await sessions('ST001')).find((s: any) => s.session_id === 'S001').start).toBe(
    '2026-12-29T12:00:00Z',
  )
  expect((await move(slot)).error.message).toMatch(/limit/)
  expect(log().trim().split('\n')).toHaveLength(3)
  await request(app).post('/reset')
  expect(log()).toBe('')
  expect((await sessions('ST001', 'upcoming'))[0].start).toBe('2026-12-22T18:00:00+05:30')
  expect((await move(slot)).ok).toBe(true)
})
test('feedback stays one line per action with unique IDs', async () => {
  const args = { student_id: 'ST001', text: 'first\nsecond' }
  const a = await call('log_feedback', args)
  const b = await call('log_feedback', args)
  expect(a.data.feedback.feedback_id).not.toBe(b.data.feedback.feedback_id)
  expect(
    log()
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).args),
  ).toEqual([args, args])
})
test.each([
  ['log_feedback', { student_id: 'ST001', text: '  ' }],
  ['escalate_to_coach', { student_id: 'ST001', reason: 'help', summary: '' }],
  ['list_sessions', { student_id: 'ST001', status: 'scheduled' }],
  ['list_students', { role: 'coach' }],
  ['search_faqs', { query: ' ' }],
] as const)('reject invalid %s', async (name, args) => {
  expect((await call(name, args)).error.code).toBe('invalid_request')
  expect(log()).toBe('')
})

test('padded session ID survives restart and the log uses canonical args', async () => {
  expect((await move(slot, ' S001 ')).ok).toBe(true)
  app = createApp(path)
  expect(JSON.parse(log()).args.session_id).toBe('S001')
  expect((await sessions('ST001')).find((s: any) => s.session_id === 'S001').start).toBe(slot)
})

test('replay accepts older logs containing padded session IDs', async () => {
  const event = { tool: 'reschedule_session', args: { session_id: ' S001 ', new_datetime: slot } }
  writeFileSync(path, JSON.stringify(event) + '\n')
  app = createApp(path)
  expect((await sessions('ST001')).find((s: any) => s.session_id === 'S001').start).toBe(slot)
})

test('unknown and out-of-scope sessions give identical responses', async () => {
  expect(await move(slot, 'S002')).toEqual(await move(slot, 'S999'))
  expect(log()).toBe('')
})

test.each([
  ['how long before a session can I move it', 'F017'],
  ['how do I move my class', 'F017'],
  ['how long is the programme', 'F001'],
  ['how is progress tracked', 'F013'],
  ['track my milestones', 'F013'],
  ['break dates', 'F016'],
  ['winter break dates', 'F016'],
  ['how can I pay', 'F014'],
  ['Who can enrol and what ages do you accept?', 'F001'],
  ['What is the Alcovia programme?', 'F001'],
  ['What if I do not show up for my session?', 'F005'],
  ['How quickly will my coach reply?', 'F006'],
  ['When do parents receive written updates?', 'F007'],
  ['Can another mentor be assigned instead?', 'F010'],
  ['Can I put the programme on hold for exams?', 'F011'],
  ['Can I use net banking?', 'F014'],
  ['Do two children in the same family get a discount?', 'F015'],
  ['Can I shift my session to another day?', 'F017'],
  ['Who can see my student information?', 'F019'],
  ['How old must my daughter be to join?', 'F001'],
  ["What happens if I can't attend a mentor session?", 'F005'],
  ['How soon do coaches respond to messages?', 'F006'],
  ['Will my parents get regular reports?', 'F007'],
  ['How do I install the Alcovia app?', 'F008'],
  ['Could I be reassigned to a different mentor?', 'F010'],
  ['Can we temporarily suspend the program?', 'F011'],
  ['Are debit cards accepted?', 'F014'],
  ['Can we pay by card?', 'F014'],
  ['Any fee reduction for both kids?', 'F015'],
  ['Can we push back our appointment?', 'F017'],
  ['Who has access to my records?', 'F019'],
])('FAQ intent %s', async (query, id) => {
  expect((await call('search_faqs', { query })).data.results[0]?.faq_id).toBe(id)
})

test.each([
  'track a parcel',
  'what is the weather during winter',
  'can I pay my electricity bill',
  'Where can I download a train timetable?',
  'Can I use my library card to borrow books?',
  'What is the weather report for tomorrow?',
  'How do I back up my mobile data?',
  'download',
  'card',
  'report',
  'data',
  'Can I download a movie?',
  'How do I report a lost wallet?',
  'Where can I buy a birthday card?',
  'How much data does the app use?',
  'How do I shift a gear?',
  'Can I put a call on hold?',
  'What if I miss my train?',
  'Do parents need a library card?',
  'Can I get a discount on flights for two?',
])(
  'ignore unrelated keyword match %s', async (query) => {
    expect((await call('search_faqs', { query })).data.results).toEqual([])
  },
)
