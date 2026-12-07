// Write only to a disposable database, never to published portfolio content.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import nextEnv from '@next/env'
import { MongoClient, ObjectId } from 'mongodb'
import { openTestBrowser, pause } from './helpers/browser.mjs'

nextEnv.loadEnvConfig(process.cwd())
assert.ok(process.env.MONGODB_URI, 'MONGODB_URI is required')
const database = `search_verify_${Date.now()}_${randomBytes(3).toString('hex')}`
const base = 'http://localhost:3008',
  code = randomBytes(24).toString('base64url')
const env = {
  ...process.env,
  MONGODB_DB: database,
  APP_ORIGIN: base,
  ADMIN_CODE: code,
  ADMIN_SESSION_SECRET: randomBytes(40).toString('base64url'),
}
const mongo = new MongoClient(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000,
  }),
  db = mongo.db(database)
let server, browser
async function search(q, cookie = '') {
  const response = await fetch(
    `${base}/api/search?q=${encodeURIComponent(q)}`,
    { headers: cookie ? { Cookie: cookie } : {} },
  )
  assert.equal(response.status, 200)
  assert.match(response.headers.get('cache-control'), /no-store/)
  return (await response.json()).results
}
try {
  await mongo.connect()
  const migrate = spawn(process.execPath, ['scripts/migrate-content.mjs'], {
    env,
    windowsHide: true,
    stdio: 'ignore',
  })
  assert.equal(await new Promise((resolve) => migrate.once('exit', resolve)), 0)
  const { _id: sourceId, ...template } = await db
    .collection('projects')
    .findOne({ id: 2 })
  assert.ok(sourceId)
  await db.collection('projects').insertMany(
    [
      {
        ...template,
        id: 9201,
        slug: 'search-a',
        title: 'IdenticalSearch',
        keywords: ['SearchFixture'],
        canonicalUrl: undefined,
      },
      {
        ...template,
        id: 9202,
        slug: 'search-b',
        title: 'IdenticalSearch',
        keywords: ['SearchFixture'],
        canonicalUrl: undefined,
      },
      {
        ...template,
        id: 9203,
        slug: 'search-private',
        title: 'PRIVATE_SEARCH_SENTINEL',
        visibility: 'private',
        canonicalUrl: undefined,
      },
      {
        ...template,
        id: 9204,
        slug: 'search-deleted',
        title: 'DELETED_SEARCH_SENTINEL',
        deletedAt: new Date(),
        canonicalUrl: undefined,
      },
    ].map((row) =>
      Object.fromEntries(
        Object.entries(row).filter(([, value]) => value !== undefined),
      ),
    ),
  )
  await db.collection('portfolio_content').insertMany([
    {
      _id: 'skills:verify-c',
      kind: 'skills',
      data: {
        name: 'C',
        group: '언어',
        description: 'C 활용 경험',
        projectIds: [],
        order: 50,
        visibility: 'public',
      },
    },
    ...['skills', 'journey', 'notes'].flatMap((kind) => [
      {
        _id: `${kind}:verify-private`,
        kind,
        slugs: ['private-sentinel'],
        data: {
          name: 'PRIVATE_SEARCH_SENTINEL',
          title: 'PRIVATE_SEARCH_SENTINEL',
          slug: 'private-sentinel',
          description: 'PRIVATE_SEARCH_SENTINEL',
          visibility: 'private',
        },
      },
      {
        _id: `${kind}:verify-deleted`,
        kind,
        slugs: ['deleted-sentinel'],
        deletedAt: new Date(),
        data: {
          name: 'DELETED_SEARCH_SENTINEL',
          title: 'DELETED_SEARCH_SENTINEL',
          slug: 'deleted-sentinel',
          description: 'DELETED_SEARCH_SENTINEL',
          visibility: 'public',
        },
      },
    ]),
  ])
  await db
    .collection('lounge_threads')
    .insertOne({
      _id: new ObjectId(),
      title: 'SECRET_SEARCH_SENTINEL',
      isSecret: true,
    })
  await db
    .collection('lounge_messages')
    .insertOne({ _id: new ObjectId(), body: 'SECRET_SEARCH_SENTINEL' })
  server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-p', '3008'],
    { env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
  )
  let ready = false
  server.stdout.on('data', (chunk) => {
    if (String(chunk).includes('Ready')) ready = true
  })
  for (let i = 0; i < 100 && !ready && server.exitCode === null; i++)
    await pause(100)
  assert.ok(ready, 'Verification server must own port 3008')
  for (const [query, expected] of [
    ['프', 'projects'],
    ['프로', 'projects'],
    ['Java 학사', 'project-2'],
    ['C', 'skill-verify-c'],
    ['java', 'skill-java'],
    [' ＪａＶａ  학사 ', 'project-2'],
    ['학사   java', 'project-2'],
    ['거래소', 'project-4'],
    ['REOWN', 'project-4'],
    ['Lounge', 'contact'],
  ]) {
    const results = await search(query)
    assert.equal(results[0]?.id, expected, query)
    assert.equal(new Set(results.map((item) => item.key)).size, results.length)
  }
  assert.deepEqual(await search('  '), [])
  assert.equal(
    (await search('IdenticalSearch')).filter((item) => item.kind === 'project')
      .length,
    2,
  )
  assert.equal((await search('Lounge')).length, 1)
  assert.equal((await search('/admin'))[0].kind, 'admin')
  assert.deepEqual(await search('.*'), [], 'Treat regex punctuation literally')
  assert.equal(
    (await fetch(`${base}/api/search?q=${'x'.repeat(161)}`)).status,
    400,
  )
  const login = await fetch(`${base}/api/admin/session`, {
    method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  for (const query of [
    'PRIVATE_SEARCH_SENTINEL',
    'DELETED_SEARCH_SENTINEL',
    'SECRET_SEARCH_SENTINEL',
  ])
    for (const auth of ['', cookie])
      assert.deepEqual(await search(query, auth), [], query)
  console.log(
    'PASS MongoDB search: short/exact/alias/multiword/Unicode, dedup, distinct same-title records, literal regex, no-store, private/deleted/secret exclusion even for administrators',
  )

  browser = await openTestBrowser({ skipEntrance: true })
  const { evaluate, wait, fill, press, click } = browser
  await browser.goto(base)
  await wait('!!document.querySelector("[role=combobox]")')
  await evaluate(`window.__searchLog=[];window.__originalFetch=window.fetch.bind(window);window.fetch=async(input,init)=>{
    if(!String(input).startsWith('/api/search?'))return window.__originalFetch(input,init);
    const q=new URL(String(input),location.origin).searchParams.get('q');window.__searchLog.push(q);
    const response=await window.__originalFetch(input,{...init,signal:undefined});
    if(window.__delayOld&&q==='java')await new Promise(resolve=>setTimeout(resolve,850));
    return response;
  }`)
  const readySearch = async (q) => {
    await fill('[role=combobox]', q)
    await wait(
      `document.querySelector('[role=listbox]')?.getAttribute('aria-busy')==='false'`,
    )
  }
  await fs.mkdir('.next/search-verification', { recursive: true })
  for (const width of [1440, 1024, 768, 390]) {
    await browser.viewport(width, 844)
    await pause(200)
    const original = await evaluate(
      `(()=>{const r=document.querySelector('.orb-search').getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})()`,
    )
    for (const query of ['프', 'Java', 'Java 학사', 'zz-no-result']) {
      await readySearch(query)
      const geometry = await evaluate(
        `(()=>{const f=document.querySelector('.orb-search').getBoundingClientRect(),l=document.querySelector('.orb-search-results').getBoundingClientRect(),nodes=[...document.querySelectorAll('.orb-node')].map(n=>n.getBoundingClientRect());return{x:f.x,y:f.y,w:f.width,h:f.height,listY:l.top,listBottom:l.bottom,overlap:nodes.some(n=>l.left<n.right&&l.right>n.left&&l.top<n.bottom&&l.bottom>n.top),scroll:document.documentElement.scrollWidth<=innerWidth+1,bar:getComputedStyle(document.querySelector('.orb-search-results')).scrollbarWidth}})()`,
      )
      for (const key of ['x', 'y', 'w', 'h'])
        assert.ok(
          Math.abs(geometry[key] - original[key]) < 1,
          `${width}: search position ${key}`,
        )
      assert.ok(geometry.listY >= original.y + original.h + 6)
      assert.ok(geometry.listBottom <= 844 - 10)
      assert.ok(geometry.scroll)
      assert.equal(geometry.overlap, false, `${width}: satellite clearance`)
      assert.equal(geometry.bar, 'none')
    }
    await readySearch('Java')
    await press('ArrowUp')
    assert.equal(
      await evaluate(
        `(()=>{const n=document.querySelector('[role=option][aria-selected=true]'),p=document.querySelector('.orb-search-results'),a=n.getBoundingClientRect(),b=p.getBoundingClientRect();return a.top>=b.top&&a.bottom<=b.bottom+1})()`,
      ),
      true,
    )
    const screenshot = await browser.send('Page.captureScreenshot', {
      format: 'png',
    })
    await fs.writeFile(
      `.next/search-verification/${width}.png`,
      Buffer.from(screenshot.data, 'base64'),
    )
    await press('Escape')
    assert.equal(
      await evaluate(
        `document.querySelector('[role=combobox]').getAttribute('aria-expanded')`,
      ),
      'false',
    )
  }
  await browser.viewport(1440, 900)
  await evaluate('window.__searchLog=[];window.__delayOld=true')
  await fill('[role=combobox]', '')
  await fill('[role=combobox]', 'Java')
  await wait(`window.__searchLog.includes('java')`)
  await readySearch('React')
  await pause(1000)
  assert.equal(
    await evaluate(`document.querySelector('[role=option]').id`),
    'result-project-4',
  )
  assert.equal(
    await evaluate(`document.querySelector('[role=combobox]').value`),
    'React',
  )
  await evaluate('window.__delayOld=false;window.__searchLog=[]')
  for (const q of ['a', 'ab', 'abc', '']) await fill('[role=combobox]', q)
  await pause(350)
  assert.deepEqual(
    await evaluate('window.__searchLog'),
    [],
    'Debounced fast input/clear makes no request',
  )
  await evaluate(
    `window.__searchLog=[];document.querySelector('[role=combobox]').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))`,
  )
  await fill('[role=combobox]', 'Java')
  await press('Enter')
  await pause(350)
  assert.deepEqual(await evaluate('window.__searchLog'), [])
  assert.equal(await evaluate('location.search'), '')
  await evaluate(
    `document.querySelector('[role=combobox]').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'Java'}))`,
  )
  await wait(
    `document.querySelector('[role=listbox]')?.getAttribute('aria-busy')==='false'`,
  )
  await press('ArrowDown')
  assert.equal(
    await evaluate(
      `document.querySelector('[role=combobox]').getAttribute('aria-activedescendant')`,
    ),
    'result-skill-java',
  )
  await press('Enter')
  await wait(`new URLSearchParams(location.search).get('category')==='skills'`)
  await browser.goto(base)
  await wait('!!document.querySelector("[role=combobox]")')
  await readySearch('Java 학사')
  await press('Enter')
  await wait(
    `new URLSearchParams(location.search).get('category')==='projects'`,
  )
  await browser.goto(base)
  await wait('!!document.querySelector("[role=combobox]")')
  await readySearch('NeoCore 팀 프로젝트 개요')
  await click('[role=option]')
  await wait(`location.pathname.startsWith('/notes/')`)
  await browser.goto(base)
  await wait('!!document.querySelector("[role=combobox]")')
  await evaluate(
    `window.__originalFetch=window.fetch.bind(window);window.fetch=async(input,init)=>String(input).startsWith('/api/search?')?new Response('{}',{status:503}):window.__originalFetch(input,init)`,
  )
  await fill('[role=combobox]', '거래소')
  await wait(
    `document.querySelector('.orb-search-results')?.textContent.includes('불러오지 못했습니다')`,
  )
  await browser.goto(base)
  await wait('!!document.querySelector("[role=combobox]")')
  await readySearch('/admin')
  await press('Enter')
  await wait(`!!document.querySelector('.cms-login')`)
  await fill('input[type=password]', code)
  await click('button[type=submit]')
  await wait(`!!document.querySelector('.cms-admin')`)
  await browser.goto(base)
  await wait('!!document.querySelector("[role=combobox]")')
  await readySearch('/admin')
  await press('Enter')
  await wait(`!!document.querySelector('.cms-admin')`)
  assert.deepEqual(browser.errors, [])
  console.log(
    'PASS Chrome: 1440/1024/768/390 geometry, satellites, hidden scrollbar, keyboard/destinations, IME, debounce, deliberately out-of-order responses, empty/error, /admin login/session routing',
  )
} finally {
  if (browser) await browser.close()
  if (server) {
    server.kill()
    await new Promise((resolve) =>
      server.exitCode !== null ? resolve() : server.once('exit', resolve),
    )
  }
  assert.match(database, /^search_verify_\d+_[a-f0-9]{6}$/)
  await db.dropDatabase()
  await mongo.close()
}
