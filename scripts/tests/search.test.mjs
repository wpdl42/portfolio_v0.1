import assert from 'node:assert/strict'
import test from 'node:test'
import {
  categorySearchItems,
  normalizeSearch,
  projectSearchItem,
  rankSearchItems,
  searchIdentity,
} from '../../lib/search.ts'
import { createSearchRequestGate } from '../../lib/search-request.ts'

const categories = [
  { id: 'projects', label: 'Projects', keywords: ['작업', 'java'], intro: '' },
  { id: 'skills', label: 'Skills', keywords: ['기술'], intro: '' },
  { id: 'contact', label: 'Lounge', keywords: ['대화'], intro: '' },
]
const detail = (overrides = {}) => ({
  id: 'project-2',
  entityId: '2',
  projectId: 2,
  label: 'Java 학사관리 시스템',
  category: 'projects',
  kind: 'project',
  tags: ['Java', 'Team'],
  aliases: ['school-system'],
  references: ['slug:school-system', 'path:/projects/2'],
  description: '수업 프로젝트',
  ...overrides,
})
const items = [
  ...categorySearchItems(categories),
  detail(),
  detail({
    id: 'skill-java',
    entityId: 'java',
    projectId: undefined,
    label: 'Java',
    category: 'skills',
    kind: 'skill',
    tags: ['언어'],
    aliases: [],
    references: [],
  }),
]

test('normalizes Unicode, case and whitespace; empty/admin are separate', () => {
  assert.equal(normalizeSearch('  ＪａＶａ \n 학사  '), 'java 학사')
  assert.equal(normalizeSearch('기술'), '기술')
  assert.deepEqual(rankSearchItems('  ', items), [])
  assert.deepEqual(
    rankSearchItems('/ADMIN', items).map((x) => x.kind),
    ['admin'],
  )
})
test('short categories give way to exact titles/aliases and specific details', () => {
  for (const q of ['프', '프로'])
    assert.equal(rankSearchItems(q, items)[0].id, 'projects')
  assert.equal(rankSearchItems('java', items)[0].id, 'skill-java')
  assert.equal(rankSearchItems(' java   학사 ', items)[0].id, 'project-2')
  assert.equal(rankSearchItems('school-system', items)[0].id, 'project-2')
  assert.equal(rankSearchItems('학교와무관', items).length, 0)
  const c = detail({
    id: 'skill-c',
    entityId: 'c',
    projectId: undefined,
    label: 'C',
    kind: 'skill',
    category: 'skills',
    aliases: [],
    references: [],
  })
  assert.equal(rankSearchItems('C', [...items, c])[0].id, 'skill-c')
})
test('exact > prefix > substring > tags > description; phrase/all-word matching', () => {
  const candidates = [
    detail({
      id: 'a',
      entityId: 'a',
      projectId: undefined,
      label: 'Database MongoDB',
      tags: [],
      aliases: [],
      references: [],
    }),
    detail({
      id: 'b',
      entityId: 'b',
      projectId: undefined,
      label: 'MongoDB',
      tags: [],
      aliases: [],
      references: [],
    }),
    detail({
      id: 'c',
      entityId: 'c',
      projectId: undefined,
      label: 'MongoDB 연결',
      tags: [],
      aliases: [],
      references: [],
    }),
    detail({
      id: 'd',
      entityId: 'd',
      projectId: undefined,
      label: 'Server',
      tags: ['MongoDB'],
      aliases: [],
      references: [],
    }),
    detail({
      id: 'e',
      entityId: 'e',
      projectId: undefined,
      label: 'Practice',
      tags: [],
      aliases: [],
      references: [],
      description: 'MongoDB 사용',
    }),
  ]
  assert.deepEqual(
    rankSearchItems('mongodb', candidates).map((x) => x.id),
    ['b', 'c', 'a', 'd', 'e'],
  )
  assert.equal(rankSearchItems('학사 java', items)[0].id, 'project-2')
  assert.equal(rankSearchItems('java nonexistent', items).length, 0)
})
test('dedup precedes limits, bridges typed IDs/slugs/routes and keeps best score', () => {
  const duplicate = detail({
    id: 'legacy',
    entityId: 'projects:002',
    label: 'Other title',
    tags: ['Java'],
  })
  const slugSource = detail({
    id: 'mongo-object',
    entityId: 'object-id',
    projectId: undefined,
    references: ['slug:school-system'],
  })
  const sources = [
    ...Array.from({ length: 8 }, () => duplicate),
    slugSource,
    ...items,
  ]
  const results = rankSearchItems('Java 학사관리 시스템', sources, 2)
  assert.equal(results[0].id, 'project-2')
  assert.equal(results.filter((x) => x.kind === 'project').length, 1)
  assert.equal(results[0].key, 'project:id:2')
  assert.equal(new Set(results.map(searchIdentity)).size, results.length)
  assert.deepEqual(
    results,
    rankSearchItems('Java 학사관리 시스템', [...sources].reverse(), 2),
  )
})
test('same-title distinct contents survive; parent and child remain separate', () => {
  const a = detail({
    id: 'a',
    entityId: '10',
    projectId: 10,
    references: ['path:/projects/10'],
  })
  const b = detail({
    id: 'b',
    entityId: '11',
    projectId: 11,
    references: ['path:/projects/11'],
  })
  const results = rankSearchItems(a.label, [
    ...categorySearchItems(categories),
    a,
    b,
  ])
  assert.equal(results.length, 3)
  assert.equal(results.filter((x) => x.kind === 'project').length, 2)
  const projected = [10, 11].map((id) =>
    projectSearchItem({
      id,
      title: 'Same title',
      routeId: '',
      description: '',
      keywords: [],
    }),
  )
  assert.equal(rankSearchItems('Same title', projected).length, 2)
})
test('short-query diversity is limited after dedup; Lounge appears once', () => {
  const many = Array.from({ length: 20 }, (_, n) =>
    detail({
      id: `p${n}`,
      entityId: String(10 + n),
      projectId: 10 + n,
      label: `프로젝트 ${n}`,
      references: [],
    }),
  )
  const results = rankSearchItems('프', [
    ...categorySearchItems(categories),
    ...many,
    ...many,
  ])
  assert.equal(results[0].kind, 'category')
  assert.equal(results.filter((x) => x.kind === 'project').length, 1)
  assert.equal(
    rankSearchItems('Lounge', categorySearchItems(categories)).length,
    1,
  )
})
test('request ordering rejects late completion even if transport ignores abort', async () => {
  const gate = createSearchRequestGate(),
    applied = []
  const old = gate.begin(),
    current = gate.begin()
  await Promise.resolve()
  if (current.isCurrent()) applied.push('current')
  await Promise.resolve()
  if (old.isCurrent()) applied.push('old')
  assert.deepEqual(applied, ['current'])
  assert.equal(old.signal.aborted, true)
  gate.cancel()
  assert.equal(current.isCurrent(), false)
  const ime = gate.begin()
  gate.cancel()
  assert.equal(ime.isCurrent(), false)
})
