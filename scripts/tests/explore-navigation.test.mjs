import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bindExploreDetail,
  parseExploreReturn,
  prepareExploreReturn,
  rememberExploreList,
  rememberExploreReturn,
  restoreExploreList,
} from '../../lib/explore-navigation.ts'

const parent = {
  category: 'projects',
  url: '/?category=projects&view=partial&filter=Web&sort=Oldest&page=2',
  scrollTop: 180,
  filter: 'Web',
  sort: 'Oldest',
  projectId: 3,
  focusHref: '/projects/3',
  detailPath: '/projects/3',
}
test('validates local category URLs and whitelists bounded return-state fields', () => {
  assert.equal(
    parseExploreReturn({ ...parent, url: 'https://example.com' }, 'projects'),
    null,
  )
  assert.equal(
    parseExploreReturn(
      { ...parent, url: '//example.com/?category=projects&view=partial' },
      'projects',
    ),
    null,
  )
  assert.equal(
    parseExploreReturn(
      { ...parent, url: '/?category=notes&view=partial' },
      'projects',
    ),
    null,
  )
  assert.equal(
    parseExploreReturn(
      { ...parent, url: '/?category=projects&view=closed' },
      'projects',
    ),
    null,
  )
  assert.equal(
    parseExploreReturn({ ...parent, url: '/?category=projects' }, 'projects')
      .url,
    '/?category=projects',
    'Legacy URLs without view retain their partial-state meaning',
  )
  assert.deepEqual(
    parseExploreReturn(
      { ...parent, scrollTop: -10, extra: 'ignored' },
      'projects',
    ),
    { ...parent, scrollTop: 0, token: undefined },
  )
})
test('binds real card entry, restores state after refresh, and rejects stale direct entries', () => {
  const values = new Map()
  globalThis.sessionStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  }
  globalThis.location = {
    pathname: '/',
    search: parent.url.slice(1),
    href: `https://portfolio.invalid${parent.url}`,
  }
  globalThis.history = {
    state: { nextInternal: true },
    replaceState(state) {
      this.state = state
    },
  }
  rememberExploreReturn(parent)
  const listState = history.state
  location.pathname = '/projects/3'
  location.search = ''
  location.href = 'https://portfolio.invalid/projects/3'
  history.state = { nextInternal: true }
  bindExploreDetail(location.pathname)
  const detailState = history.state
  assert.ok(detailState.portfolioExploreDetail)
  assert.equal(prepareExploreReturn('projects', location.pathname), parent.url)
  history.state = { nextInternal: true }
  const restored = restoreExploreList('projects', parent.url)
  assert.equal(restored.scrollTop, 180)
  assert.equal(restored.focusHref, '/projects/3')
  history.state = detailState
  assert.equal(
    prepareExploreReturn('projects', '/projects/3'),
    parent.url,
    'Reload retains bound history state',
  )
  history.state = listState
  assert.equal(
    restoreExploreList('projects', parent.url).sort,
    'Oldest',
    'Browser Back retains its own snapshot',
  )
  history.state = { nextInternal: true }
  assert.equal(
    prepareExploreReturn('projects', '/projects/3'),
    '/?category=projects&view=expanded',
    'Direct entry must not reuse stale state',
  )
  assert.equal(
    prepareExploreReturn('notes', '/notes/test-note'),
    '/?category=notes&view=expanded',
  )
  assert.equal(
    prepareExploreReturn('projects', '/projects/experiment-01'),
    '/?category=projects&view=expanded&filter=Experiments',
  )
  rememberExploreList(parent)
  assert.equal(history.state.nextInternal, true, 'Preserve Next history fields')
})
