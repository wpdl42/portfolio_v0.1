// Mutations are restricted to a disposable database, never the portfolio database.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import nextEnv from '@next/env'
import { MongoClient, ObjectId } from 'mongodb'
import { migrateGuestbook } from '../lib/lounge/migration.mjs'
import { openTestBrowser, pause } from './helpers/browser.mjs'

nextEnv.loadEnvConfig(process.cwd())
assert.ok(process.env.MONGODB_URI, 'MONGODB_URI must be configured')
const database = `lounge_verify_${Date.now()}_${randomBytes(3).toString('hex')}`
const base = 'http://localhost:3007',
  code = randomBytes(24).toString('base64url'),
  password = randomBytes(16).toString('base64url')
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
async function api(
  route = '',
  method = 'GET',
  body,
  cookie = '',
  origin = base,
) {
  const response = await fetch(`${base}/api/guestbook${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  return {
    status: response.status,
    data: await response.json(),
    cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '',
    headers: response.headers,
  }
}
const run = (args) =>
  new Promise((resolve) =>
    spawn(process.execPath, args, {
      env,
      windowsHide: true,
      stdio: 'ignore',
    }).once('exit', resolve),
  )
const login = async (nickname) => {
  const result = await api('/session', 'POST', { nickname, password })
  assert.equal(result.status, 200)
  return result.cookie
}
const create = (
  title,
  isSecret,
  cookie,
  body = `Body for ${title}`,
  requestId = randomUUID(),
) => api('', 'POST', { title, body, isSecret, requestId }, cookie)
const reply = (id, body, cookie, requestId = randomUUID()) =>
  api(`/${id}/messages`, 'POST', { body, requestId }, cookie)
const detail = (id, cookie = '') => api(`/${id}`, 'GET', undefined, cookie)
const capture = async (name) => {
  await pause(250)
  const directory = path.join(process.cwd(), '.next', 'lounge-verification')
  await fs.mkdir(directory, { recursive: true })
  const result = await browser.send('Page.captureScreenshot', { format: 'png' })
  await fs.writeFile(
    path.join(directory, `${name}.png`),
    Buffer.from(result.data, 'base64'),
  )
}
async function confirmNavigation(trigger, accept, type = 'confirm') {
  const count = browser.dialogs.length
  const pending = trigger()
  for (let i = 0; i < 100 && browser.dialogs.length === count; i++)
    await pause(30)
  assert.equal(
    browser.dialogs[count]?.type,
    type,
    'Leaving a draft must request confirmation',
  )
  await browser.send('Page.handleJavaScriptDialog', { accept })
  await pending
  await pause(100)
  assert.equal(
    browser.dialogs.length,
    count + 1,
    'One action must open only one confirmation',
  )
}

try {
  await mongo.connect()
  assert.equal(await run(['scripts/migrate-content.mjs']), 0)
  const oldDate = new Date('2025-09-01T10:00:00Z'),
    legacyId = new ObjectId(),
    deletedLegacyId = new ObjectId()
  await db.collection('guestbook_messages').insertMany([
    {
      _id: legacyId,
      userId: 'legacy-user',
      nickname: 'Legacy author',
      body: '\n  Legacy heading\nPreserved original content',
      isOwner: false,
      createdAt: oldDate,
    },
    {
      _id: deletedLegacyId,
      userId: 'legacy-user',
      nickname: 'Legacy author',
      body: 'Deleted legacy',
      isOwner: false,
      createdAt: oldDate,
      deletedAt: oldDate,
    },
  ])
  assert.equal((await migrateGuestbook(mongo, db)).inserted, 2)
  assert.equal(await db.collection('lounge_threads').countDocuments(), 0)
  assert.equal(
    (await migrateGuestbook(mongo, db, { dryRun: false })).inserted,
    2,
  )
  assert.equal(
    (await migrateGuestbook(mongo, db, { dryRun: false })).inserted,
    0,
  )
  const legacy = await db
    .collection('lounge_threads')
    .findOne({ _id: legacyId })
  assert.equal(legacy.title, 'Legacy heading')
  assert.equal(legacy.createdAt.getTime(), oldDate.getTime())
  assert.equal(
    (await db.collection('lounge_messages').findOne({ _id: legacyId })).body,
    '\n  Legacy heading\nPreserved original content',
  )
  assert.equal(await db.collection('guestbook_messages').countDocuments(), 2)
  assert.equal(
    (
      await db
        .collection('portfolio_content')
        .findOne({ _id: 'categories:contact' })
    ).data.label,
    'Lounge',
  )
  console.log(
    'PASS explicit migration: original body/author/date, hidden deleted legacy, dry-run/idempotency, stable IDs, Lounge label',
  )

  server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-p', '3007'],
    { env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
  )
  let childReady = false,
    ready = false
  server.stdout.on('data', (chunk) => {
    if (String(chunk).includes('Ready')) childReady = true
  })
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) break
    try {
      if (childReady && (await fetch(`${base}/api/guestbook/session`)).ok) {
        ready = true
        break
      }
    } catch {}
    await pause(200)
  }
  assert.ok(ready, 'The isolated verification server must own port 3007')
  const loungeAdmin = await fetch(`${base}/admin/lounge`, {
    redirect: 'manual',
  })
  assert.equal(loungeAdmin.status, 307)
  assert.match(loungeAdmin.headers.get('location'), /admin\/login\?returnTo=/)
  assert.equal((await create('Unauthorized', false, '')).status, 401)
  const writer = await login('Writer'),
    other = await login('OtherVisitor')
  const wrong = await api('/session', 'POST', {
    nickname: 'Writer',
    password: 'wrong-password',
  })
  assert.equal(wrong.status, 401)
  assert.match(wrong.data.error, /비밀번호가 틀렸습니다.*사용 중인 닉네임/)
  const storedUser = await db
    .collection('guestbook_users')
    .findOne({ nicknameKey: 'writer' })
  assert.ok(
    storedUser.passwordHash && !JSON.stringify(storedUser).includes(password),
  )
  assert.equal(
    (await api('/session', 'POST', { nickname: ' Ｗｒｉｔｅｒ ', password }))
      .data.registered,
    false,
  )
  const rawAdmin = await fetch(`${base}/api/admin/session`, {
    method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  assert.equal(rawAdmin.status, 200)
  const admin = rawAdmin.headers.get('set-cookie').split(';')[0]
  const pub = await create(
      'Public topic',
      false,
      writer,
      'Public first message',
    ),
    sec = await create(
      'SECRET_TITLE_SENTINEL',
      true,
      writer,
      'SECRET_BODY_SENTINEL',
    )
  assert.equal(pub.status, 201)
  assert.equal(sec.status, 201)
  assert.equal(
    (await create('Administrator first story', false, admin)).data.thread
      .status,
    'waiting',
  )
  const id = pub.data.thread.id,
    secret = sec.data.thread.id
  for (const cookie of ['', other]) {
    for (const route of ['', '?q=SECRET', '?scope=public&q=SECRET']) {
      const result = await api(route, 'GET', undefined, cookie)
      assert.equal(result.status, 200)
      assert.ok(!JSON.stringify(result.data).includes('SECRET_'))
      assert.ok(
        result.data.threads.every(
          (thread) =>
            !Object.hasOwn(thread, 'body') &&
            !Object.hasOwn(thread, 'messages'),
        ),
      )
      const locked = result.data.threads.find((thread) => thread.id === secret)
      if (!route) {
        assert.ok(
          locked,
          'Secret stories must have a placeholder in the public list',
        )
        assert.equal(locked.canRead, false)
        assert.equal(locked.title, '비밀글')
        assert.equal(locked.nickname, '')
        assert.equal(locked.status, null)
        assert.equal(locked.canReply, false)
        assert.equal(locked.canManage, false)
        assert.equal(result.headers.get('cache-control'), 'no-store')
        assert.ok(result.headers.get('vary')?.includes('Cookie'))
        assert.ok(
          !result.data.threads.some(
            (thread) => thread.id === deletedLegacyId.toHexString(),
          ),
        )
      } else
        assert.equal(
          locked,
          undefined,
          'Public title searches must not probe private titles',
        )
    }
    for (const route of [`/${secret}`, `/${secret}?messages=trash`])
      assert.equal((await api(route, 'GET', undefined, cookie)).status, 404)
    for (const [method, body] of [
      ['PATCH', { title: 'Intrusion', version: 1 }],
      ['DELETE', { version: 1 }],
      ['PATCH', { action: 'restore', version: 1 }],
    ])
      assert.equal(
        (await api(`/${secret}`, method, body, cookie)).status,
        cookie ? 404 : 401,
      )
    assert.equal(
      (await reply(secret, 'Intrusion', cookie)).status,
      cookie ? 404 : 401,
    )
  }
  for (const cookie of [writer, admin]) {
    assert.equal((await detail(secret, cookie)).status, 200)
    const visible = (
      await api('?scope=public', 'GET', undefined, cookie)
    ).data.threads.find((thread) => thread.id === secret)
    assert.equal(visible.canRead, true)
    assert.equal(visible.title, 'SECRET_TITLE_SENTINEL')
    const found = (
      await api('?scope=public&q=SECRET', 'GET', undefined, cookie)
    ).data.threads.find((thread) => thread.id === secret)
    assert.equal(
      found.canRead,
      true,
      'The unified list still searches private stories accessible to their author or administrator',
    )
  }
  assert.ok(
    (await api('?scope=mine', 'GET', undefined, writer)).data.threads.some(
      (thread) => thread.id === secret,
    ),
  )
  assert.ok(
    (await api('?scope=all', 'GET', undefined, admin)).data.threads.some(
      (thread) => thread.id === secret,
    ),
  )
  assert.equal((await api('?scope=mine')).status, 401)
  assert.equal((await api('?scope=all', 'GET', undefined, other)).status, 403)
  assert.equal((await reply(id, 'Intrusion', other)).status, 403)
  assert.equal((await detail(id, other)).data.thread.canReply, false)
  const html = await fetch(`${base}/?category=contact&thread=${secret}`).then(
    (response) => response.text(),
  )
  assert.ok(
    !html.includes('SECRET_TITLE_SENTINEL') &&
      !html.includes('SECRET_BODY_SENTINEL'),
  )
  assert.equal(sec.headers.get('cache-control'), 'no-store')
  console.log(
    'PASS privacy: locked public-list placeholders, masked titles/authors/status, private-search exclusion, author/admin access and no-store responses',
  )

  assert.equal(pub.data.thread.status, 'waiting')
  const answered = await reply(id, 'Administrator answer', admin)
  assert.equal(answered.data.thread.status, 'answered')
  const adminMessage = answered.data.messages.at(-1),
    key = randomUUID()
  const followups = await Promise.all([
    reply(id, 'Author follow-up', writer, key),
    reply(id, 'Author follow-up', writer, key),
  ])
  assert.ok(followups.every((result) => result.status === 201))
  let conversation = (await detail(id, writer)).data
  assert.equal(conversation.thread.status, 'waiting')
  assert.equal(conversation.messages.length, 3)
  const last = conversation.messages.at(-1)
  assert.equal(
    (
      await api(
        `/${id}/messages/${adminMessage.id}`,
        'DELETE',
        { version: 1 },
        writer,
      )
    ).status,
    403,
  )
  assert.equal(
    (
      await api(
        `/${secret}/messages/${sec.data.messages[0].id}`,
        'PATCH',
        { body: 'Intrusion', version: 1 },
        other,
      )
    ).status,
    404,
  )
  assert.equal(
    (await api(`/${id}/messages/${last.id}`, 'DELETE', { version: 1 }, writer))
      .status,
    200,
  )
  assert.equal((await detail(id, writer)).data.thread.status, 'answered')
  assert.equal(
    (await api(`/${id}?messages=trash`, 'GET', undefined, writer)).data
      .messages[0].id,
    last.id,
  )
  assert.equal(
    (
      await api(
        `/${id}/messages/${last.id}`,
        'PATCH',
        { action: 'restore', version: 2 },
        writer,
      )
    ).status,
    200,
  )
  assert.equal((await detail(id, writer)).data.thread.status, 'waiting')
  assert.equal(
    (
      await api(
        `/${id}/messages/${last.id}`,
        'PATCH',
        { body: 'Edited follow-up', version: 3 },
        writer,
      )
    ).status,
    200,
  )
  conversation = (await detail(id, writer)).data
  assert.equal(conversation.messages.at(-1).body, 'Edited follow-up')
  assert.equal(
    (
      await api(
        `/${id}`,
        'PATCH',
        { title: 'Updated public topic', version: conversation.thread.version },
        writer,
      )
    ).status,
    200,
  )
  assert.equal(
    (await api(`/${id}`, 'PATCH', { isSecret: true, version: 1 }, writer))
      .status,
    422,
  )
  assert.equal(
    (
      await api(
        `/${id}`,
        'DELETE',
        { version: (await detail(id, writer)).data.thread.version },
        writer,
      )
    ).status,
    200,
  )
  assert.equal((await detail(id)).status, 404)
  assert.equal((await reply(id, 'Hidden', writer)).status, 404)
  const deleted = (
    await api('?scope=trash', 'GET', undefined, writer)
  ).data.threads.find((thread) => thread.id === id)
  assert.ok(deleted)
  await migrateGuestbook(mongo, db, { dryRun: false })
  assert.equal(
    (await detail(id)).status,
    404,
    'Migration must not restore deleted topics',
  )
  assert.equal(
    (
      await api(
        `/${id}`,
        'PATCH',
        { action: 'restore', version: deleted.version },
        writer,
      )
    ).status,
    200,
  )
  assert.equal((await detail(id)).data.messages.length, 3)
  const oldDeleted = (
    await api('?scope=trash', 'GET', undefined, admin)
  ).data.threads.find((thread) => thread.id === deletedLegacyId.toHexString())
  await api(
    `/${oldDeleted.id}`,
    'PATCH',
    { action: 'restore', version: oldDeleted.version },
    admin,
  )
  assert.equal(
    (await detail(oldDeleted.id)).data.messages[0].body,
    'Deleted legacy',
  )
  console.log(
    'PASS conversations: author/admin follow-ups, last valid message status, edit/delete/trash/restore authorization, concurrent send deduplication',
  )

  for (const [title, body] of [
    ['   ', 'Body'],
    ['x'.repeat(81), 'Body'],
    ['Invalid body', 'x'.repeat(5001)],
  ])
    assert.equal((await create(title, false, writer, body)).status, 422)
  assert.equal(
    (
      await api(
        '',
        'POST',
        {
          title: 'Forged',
          body: 'No',
          isSecret: false,
          requestId: randomUUID(),
          userId: 'forged',
        },
        writer,
      )
    ).status,
    422,
  )
  assert.equal(
    (
      await api(
        '',
        'POST',
        { title: 'CSRF', body: 'No', isSecret: false, requestId: randomUUID() },
        writer,
        'https://other.example',
      )
    ).status,
    403,
  )
  await db.command({
    collMod: 'lounge_messages',
    validator: { body: { $ne: 'ATOMIC_FAILURE_SENTINEL' } },
  })
  assert.equal(
    (
      await create(
        'Atomic failure topic',
        false,
        writer,
        'ATOMIC_FAILURE_SENTINEL',
      )
    ).status,
    503,
  )
  assert.equal(
    await db
      .collection('lounge_threads')
      .countDocuments({ title: 'Atomic failure topic' }),
    0,
  )
  await db.command({ collMod: 'lounge_messages', validator: {} })
  const createKey = randomUUID(),
    copies = await Promise.all([
      create('Create once', false, writer, 'One first message', createKey),
      create('Create once', false, writer, 'One first message', createKey),
    ])
  assert.ok(copies.every((result) => result.status === 201))
  assert.equal(copies[0].data.thread.id, copies[1].data.thread.id)
  assert.equal(
    await db
      .collection('lounge_messages')
      .countDocuments({ threadId: new ObjectId(copies[0].data.thread.id) }),
    1,
  )
  console.log(
    'PASS validation/transactions: title/body limits, identity injection/CSRF rejected, first-message failure rolls back thread, idempotent creation',
  )
  const history = Array.from({ length: 55 }, (_, index) => ({
    _id: new ObjectId(),
    threadId: new ObjectId(id),
    userId: storedUser._id,
    nickname: 'Writer',
    isOwner: false,
    body: `History message ${index}`,
    createdAt: new Date(Date.now() - 10000 + index),
    updatedAt: new Date(),
    deletedAt: null,
    version: 1,
  }))
  history.push({
    ...history[0],
    _id: ObjectId.createFromTime(1),
    isOwner: true,
    body: 'Newest by time, oldest ObjectId',
    createdAt: new Date(),
  })
  await db.collection('lounge_messages').insertMany(history)
  const latest = (await detail(id, writer)).data,
    earlier = (
      await api(
        `/${id}?before=${latest.previousCursor}`,
        'GET',
        undefined,
        writer,
      )
    ).data
  assert.equal(latest.thread.status, 'answered')
  assert.equal(latest.messages.at(-1).body, 'Newest by time, oldest ObjectId')
  assert.equal(
    new Set(
      [...earlier.messages, ...latest.messages].map((message) => message.id),
    ).size,
    59,
  )
  assert.equal(earlier.messages[0].body, 'Public first message')

  for (let i = 0; i < 24; i++) {
    const threadId = new ObjectId(),
      now = new Date(),
      common = {
        userId: 'fixture',
        nickname: 'Fixture',
        isOwner: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        version: 1,
      }
    await db
      .collection('lounge_threads')
      .insertOne({
        _id: threadId,
        ...common,
        title: `Fixture title ${i}`,
        isSecret: false,
      })
    await db
      .collection('lounge_messages')
      .insertOne({
        _id: new ObjectId(),
        threadId,
        ...common,
        body: 'BODY_MUST_NOT_APPEAR_IN_LIST',
      })
  }
  const first = (await api()).data,
    second = (await api(`?before=${first.nextCursor}`)).data
  assert.equal(first.threads.length, 20)
  assert.ok(second.threads.length > 0)
  assert.equal(
    new Set([...first.threads, ...second.threads].map((thread) => thread.id))
      .size,
    first.threads.length + second.threads.length,
  )

  browser = await openTestBrowser({ skipEntrance: true })
  await browser.goto(`${base}/?category=contact&view=partial`)
  await browser.wait('document.querySelectorAll(".lounge-thread").length > 0')
  assert.equal(
    await browser.evaluate(
      'document.querySelector("#category-contact").textContent.trim()',
    ),
    'Lounge',
  )
  assert.equal(
    await browser.evaluate('!!document.querySelector(".lounge-auth")'),
    false,
  )
  assert.equal(
    await browser.evaluate(
      `[...document.querySelectorAll('.lounge-list-toolbar [aria-pressed]')].filter(node=>node.textContent==='전체글').length`,
    ),
    1,
  )
  assert.equal(
    await browser.evaluate(
      'document.querySelector(".lounge-list-toolbar [aria-pressed=true]").textContent',
    ),
    '전체글',
  )
  await browser.evaluate(
    `[...document.querySelectorAll('.lounge-list-toolbar button')].find(button=>button.textContent==='내 글').click()`,
  )
  await browser.wait('!!document.querySelector(".lounge-signin-note")')
  assert.equal(
    await browser.evaluate('!!document.querySelector(".lounge-auth")'),
    false,
    'My stories must not open login',
  )
  assert.equal(
    await browser.evaluate(
      'document.querySelector(".lounge-list-toolbar button[aria-pressed=true]").textContent',
    ),
    '내 글',
  )
  await browser.evaluate(
    `[...document.querySelectorAll('.lounge-list-toolbar button')].find(button=>button.textContent==='전체글').click()`,
  )
  await browser.wait('document.querySelectorAll(".lounge-thread").length > 0')
  assert.equal(
    await browser.evaluate(
      'document.querySelector(".lounge-list").textContent.includes("BODY_MUST_NOT_APPEAR_IN_LIST")',
    ),
    false,
  )
  assert.equal(
    await browser.evaluate(
      'getComputedStyle(document.querySelector(".orb-scene")).filter',
    ),
    'blur(5px)',
  )
  await capture('list-desktop')
  await browser.click('.guestbook-more')
  await browser.wait('document.querySelectorAll(".lounge-thread").length > 20')
  await browser.wait(
    `!!document.querySelector('[data-thread-id="${secret}"][data-locked=true]')`,
  )
  assert.equal(
    await browser.evaluate(
      `document.querySelector('[data-thread-id="${secret}"] .lounge-answer-badge')`,
    ),
    null,
  )
  await browser.click(`[data-thread-id="${secret}"]`)
  assert.equal(
    await browser.evaluate(
      '!!document.querySelector(".lounge-conversation, .lounge-auth")',
    ),
    false,
  )
  assert.equal(
    await browser.evaluate(
      'new URLSearchParams(location.search).has("thread")',
    ),
    false,
  )
  assert.ok(
    !(await browser.evaluate(
      'document.querySelector(".lounge").textContent.includes("SECRET_")',
    )),
  )
  const lastListId = await browser.evaluate(
    'document.querySelectorAll(".lounge-thread")[document.querySelectorAll(".lounge-thread").length-1].dataset.threadId',
  )
  await browser.evaluate(
    'document.querySelectorAll(".lounge-thread")[document.querySelectorAll(".lounge-thread").length-1].scrollIntoView({block:"center"})',
  )
  const savedTop = await browser.evaluate(
    'document.querySelector(".orb-editorial-content").scrollTop',
  )
  await browser.click(`[data-thread-id="${lastListId}"]`)
  await browser.wait('!!document.querySelector(".lounge-conversation")')
  await browser.click('.lounge-back')
  await browser.wait(
    `document.activeElement.dataset.threadId === '${lastListId}'`,
  )
  assert.ok(
    (await browser.evaluate(
      'document.querySelectorAll(".lounge-thread").length',
    )) > 20,
  )
  assert.ok(
    Math.abs(
      (await browser.evaluate(
        'document.querySelector(".orb-editorial-content").scrollTop',
      )) - savedTop,
    ) < 5,
  )
  await browser.click('.lounge-new')
  await browser.fill('#lounge-title', 'Browser draft title')
  await browser.fill(
    '#lounge-body',
    'Draft body preserved across authentication',
  )
  await capture('new-auth-desktop')
  await confirmNavigation(() => browser.click('.orb-editorial-close'), false)
  await confirmNavigation(() => browser.press('Escape'), false)
  await confirmNavigation(() => browser.evaluate('history.back()'), false)
  assert.equal(
    await browser.evaluate('document.querySelector("#lounge-title").value'),
    'Browser draft title',
  )
  assert.equal(
    await browser.evaluate('document.querySelector("#lounge-body").value'),
    'Draft body preserved across authentication',
  )
  assert.equal(
    await db
      .collection('lounge_threads')
      .countDocuments({ title: 'Browser draft title' }),
    0,
  )
  await browser.fill('input[name=nickname]', 'BrowserVisitor')
  await browser.fill('input[name=password]', password)
  await browser.click('.lounge-auth button[type=submit]')
  await browser.wait('!document.querySelector(".lounge-auth")')
  await capture('new-desktop')
  assert.equal(
    await browser.evaluate('document.querySelector("#lounge-body").value'),
    'Draft body preserved across authentication',
  )
  await browser.evaluate(
    `window.loungeFetch = window.fetch; window.fetch = (url, options) => options?.method === 'POST' && url === '/api/guestbook' ? Promise.resolve(new Response(JSON.stringify({error:'새 글 저장 실패'}),{status:503})) : window.loungeFetch(url, options)`,
  )
  await browser.click('.lounge-compose button[type=submit]')
  await browser.wait(
    'document.querySelector(".lounge > [role=alert]")?.textContent.includes("새 글 저장 실패")',
  )
  assert.equal(
    await browser.evaluate('document.querySelector("#lounge-title").value'),
    'Browser draft title',
  )
  assert.equal(
    await browser.evaluate('document.querySelector("#lounge-body").value'),
    'Draft body preserved across authentication',
  )
  await browser.evaluate(
    'window.fetch = window.loungeFetch; delete window.loungeFetch',
  )
  await browser.click('.lounge-compose button[type=submit]')
  await browser.wait('!!document.querySelector(".lounge-conversation")')
  const browserId = await browser.evaluate(
    'new URLSearchParams(location.search).get("thread")',
  )
  await browser.fill('#lounge-reply', 'Retry this reply')
  await confirmNavigation(() => browser.click('.lounge-back'), false)
  assert.equal(
    await browser.evaluate('document.querySelector("#lounge-reply").value'),
    'Retry this reply',
  )
  await browser.evaluate(
    `window.loungeFetch = window.fetch; window.fetch = (url, options) => options?.method === 'POST' && String(url).includes('/messages') ? Promise.resolve(new Response(JSON.stringify({error:'저장 실패 테스트'}),{status:503})) : window.loungeFetch(url, options)`,
  )
  await browser.click('.lounge-reply button[type=submit]')
  await browser.wait(
    'document.querySelector(".lounge-conversation [role=alert]")?.textContent.includes("저장 실패")',
  )
  assert.equal(
    await browser.evaluate('document.querySelector("#lounge-reply").value'),
    'Retry this reply',
  )
  await browser.evaluate(
    'window.fetch = window.loungeFetch; delete window.loungeFetch',
  )
  await browser.click('.lounge-reply button[type=submit]')
  await browser.wait(
    'document.querySelectorAll(".lounge-messages li").length === 2',
  )
  await browser.goto(
    `${base}/?category=contact&view=partial&thread=${browserId}`,
  )
  await browser.wait(
    'document.querySelectorAll(".lounge-messages li").length === 2',
  )
  await browser.click('.lounge-back')
  await browser.wait(
    `document.activeElement.dataset.threadId === '${browserId}'`,
  )
  await browser.click('.lounge-new')
  await browser.fill('#lounge-title', 'Cancelled draft')
  await browser.fill('#lounge-body', 'Never insert this')
  await confirmNavigation(
    () => browser.click('.lounge-compose button[type=button]'),
    true,
  )
  await browser.wait('!!document.querySelector(".lounge-list")')
  assert.equal(
    await db
      .collection('lounge_threads')
      .countDocuments({ title: 'Cancelled draft' }),
    0,
  )
  await browser.wait(
    `!!document.querySelector('[data-thread-id="${browserId}"]')`,
  )
  await browser.click(`[data-thread-id="${browserId}"]`)
  await browser.wait('!!document.querySelector(".lounge-conversation")')
  await browser.fill('#lounge-reply', 'Discard on close')
  await confirmNavigation(() => browser.press('Escape'), true)
  await browser.wait('!!document.querySelector(".lounge-list")')
  await browser.press('Escape')
  await browser.wait('!document.querySelector(".orb-editorial")')
  await browser.goto(`${base}/?category=contact&thread=${browserId}`)
  await browser.wait('!!document.querySelector(".lounge-conversation")')
  await browser.click('.lounge-back')
  await browser.wait('!!document.querySelector(".lounge-list")')
  await browser.evaluate('history.back()')
  await browser.wait('!!document.querySelector(".lounge-conversation")')
  await browser.press('Escape')
  await browser.wait('!!document.querySelector(".lounge-list")')
  await browser.press('Escape')
  await browser.wait('!document.querySelector(".orb-editorial")')
  await browser.wait('document.activeElement.id === "category-contact"')
  await browser.viewport(390, 844)
  await browser.goto(
    `${base}/?category=contact&view=partial&thread=${browserId}`,
  )
  await browser.wait('!!document.querySelector(".lounge-conversation")')
  const assertPinnedReply = async () => {
    await pause(450)
    const layout = await browser.evaluate(`(() => {
      const reply = document.querySelector('.lounge-reply').getBoundingClientRect()
      const scroll = document.querySelector('.lounge-conversation-scroll')
      return { bottom: reply.bottom, top: reply.top, scrollBottom: scroll.getBoundingClientRect().bottom,
        scrollHeight: scroll.clientHeight, viewport: visualViewport?.height ?? innerHeight }
    })()`)
    assert.ok(
      Math.abs(layout.bottom - layout.viewport) < 2,
      'The reply composer must stay at the viewport bottom, even for a short conversation',
    )
    assert.ok(
      layout.scrollHeight > 0 && layout.scrollBottom <= layout.top + 1,
      'Messages must scroll above, not behind, the composer',
    )
  }
  await assertPinnedReply()
  await browser.fill('#lounge-reply', 'Mobile follow-up')
  await browser.viewport(390, 500)
  await pause(200)
  await assertPinnedReply()
  await browser.evaluate(
    'document.querySelector("#lounge-reply").focus(); document.querySelector("#lounge-reply").scrollIntoView({block:"center"})',
  )
  const button = await browser.evaluate(
    '(()=>{const r=document.querySelector(".lounge-reply button").getBoundingClientRect();return {top:r.top,bottom:r.bottom}})()',
  )
  assert.ok(
    button.top >= 0 && button.bottom <= 500,
    'Reply submit must fit in a keyboard-reduced viewport',
  )
  await browser.click('.lounge-reply button[type=submit]')
  await browser.wait(
    'document.querySelectorAll(".lounge-messages li").length === 3',
  )
  await browser.fill('#lounge-reply', 'Keep the reading position')
  await browser.evaluate(
    'document.querySelector(".lounge-conversation-scroll").scrollTop = 100',
  )
  const readingPosition = await browser.evaluate(
    'document.querySelector(".lounge-conversation-scroll").scrollTop',
  )
  assert.ok(
    readingPosition > 0,
    'The conversation must have an independently scrollable reading area',
  )
  await browser.click('.lounge-reply button[type=submit]')
  await browser.wait(
    'document.querySelectorAll(".lounge-messages li").length === 4',
  )
  assert.ok(
    Math.abs(
      (await browser.evaluate(
        'document.querySelector(".lounge-conversation-scroll").scrollTop',
      )) - readingPosition,
    ) < 10,
    'Sending must not force a reader to the bottom',
  )
  await assertPinnedReply()
  assert.equal(
    await browser.evaluate(
      'document.documentElement.scrollWidth <= innerWidth',
    ),
    true,
  )
  await browser.viewport(390, 844)
  await capture('conversation-mobile')
  await browser.click('.lounge-back')
  await browser.wait(
    '!!document.querySelector(".lounge-list") && !document.querySelector(".lounge-conversation")',
  )
  await browser.click('.lounge-new')
  await browser.fill('#lounge-title', 'Mobile secret topic')
  await browser.fill('#lounge-body', 'Mobile secret content')
  await browser.click('.lounge-secret input')
  await capture('new-mobile')
  await browser.click('.lounge-compose button[type=submit]')
  await browser.wait('!!document.querySelector(".lounge-conversation")')
  assert.match(
    await browser.evaluate(
      'document.querySelector(".lounge-conversation header").textContent',
    ),
    /비밀글/,
  )
  await browser.fill('#lounge-reply', 'Discard on back')
  await confirmNavigation(() => browser.evaluate('history.back()'), true)
  await browser.wait(
    'document.querySelector(".lounge-list")?.textContent.includes("Mobile secret topic")',
  )
  await browser.evaluate(
    `[...document.querySelectorAll('.lounge-thread')].find(button=>button.textContent.includes('Mobile secret topic')).click()`,
  )
  await browser.wait('!!document.querySelector(".lounge-conversation")')
  await capture('secret-mobile')
  await browser.click('.lounge-back')
  await browser.wait('!!document.querySelector(".lounge-list")')
  await browser.evaluate(
    `[...document.querySelectorAll('.lounge-list-toolbar button')].find(button=>button.textContent==='내 글').click()`,
  )
  await browser.wait(
    'document.querySelector(".lounge-list").textContent.includes("Mobile secret topic")',
  )
  await browser.evaluate(
    `[...document.querySelectorAll('.lounge-thread')].find(button=>button.textContent.includes('Mobile secret topic')).click()`,
  )
  await browser.wait('!!document.querySelector(".lounge-conversation")')
  const browserSecretId = await browser.evaluate(
    'new URLSearchParams(location.search).get("thread")',
  )
  await browser.click('.lounge-conversation-scroll > header .lounge-danger')
  await browser.wait('!!document.querySelector("dialog[open]")')
  await browser.press('Escape')
  await browser.wait('!document.querySelector("dialog")')
  assert.equal(
    await browser.evaluate('!!document.querySelector(".lounge-conversation")'),
    true,
    'Escape cancels deletion without closing Lounge',
  )
  await browser.click('.lounge-conversation-scroll > header .lounge-danger')
  await browser.click('dialog .cms-danger')
  await browser.wait(
    '!!document.querySelector(".lounge-list") && !document.querySelector(".lounge-conversation")',
  )
  await browser.evaluate(
    `[...document.querySelectorAll('.lounge-list-toolbar button')].find(button=>button.textContent==='휴지통').click()`,
  )
  await browser.wait('!!document.querySelector(".lounge-trash-row button")')
  await browser.click('.lounge-trash-row button')
  await browser.wait('!document.querySelector(".lounge-trash-row")')
  assert.equal((await detail(browserSecretId, admin)).status, 200)
  await browser.press('Escape')
  await browser.wait('!document.querySelector(".orb-editorial")')
  assert.notEqual(
    await browser.evaluate('document.body.style.overflow'),
    'hidden',
  )
  await browser.send('Network.clearBrowserCookies')
  await browser.goto(`${base}/?category=contact`)
  await browser.wait(
    `!!document.querySelector('[data-thread-id="${browserSecretId}"][data-locked=true]')`,
  )
  assert.ok(
    !(await browser.evaluate(
      'document.querySelector(".lounge").textContent.includes("Mobile secret topic")',
    )),
  )
  await browser.evaluate(
    `document.querySelector('[data-thread-id="${browserSecretId}"]').focus()`,
  )
  await browser.press('Enter')
  assert.equal(
    await browser.evaluate(
      '!!document.querySelector(".lounge-conversation, .lounge-auth")',
    ),
    false,
  )
  assert.equal(
    await browser.evaluate(
      'new URLSearchParams(location.search).has("thread")',
    ),
    false,
  )
  await capture('locked-public-mobile')
  await browser.goto(`${base}/?category=contact&thread=${browserSecretId}`)
  await browser.wait('!!document.querySelector(".lounge-not-found")')
  assert.ok(
    !(await browser.evaluate(
      'document.querySelector(".lounge").textContent.includes("Mobile secret content")',
    )),
  )
  await browser.goto(`${base}/?category=contact&thread=${id}`)
  await browser.wait('!!document.querySelector(".lounge-conversation")')
  assert.equal(
    await browser.evaluate('!!document.querySelector(".lounge-reply")'),
    false,
  )
  await browser.evaluate(
    `[...document.querySelectorAll('.lounge-conversation button')].find(button=>button.textContent==='이전 대화 더 보기').click()`,
  )
  await browser.wait(
    'document.querySelectorAll(".lounge-messages li").length === 59',
  )
  await browser.goto(`${base}/admin/login`)
  await browser.fill('input[type=password]', code)
  await browser.click('button[type=submit]')
  await browser.wait('!!document.querySelector(".cms-admin")')
  assert.equal(
    await browser.evaluate(
      '[...document.querySelectorAll(".cms-admin-nav a")].some(a=>a.getAttribute("href")==="/admin/lounge")',
    ),
    true,
  )
  await browser.viewport(1440, 900)
  await browser.goto(`${base}/admin/lounge`)
  await browser.wait(
    'document.querySelector(".lounge-list-toolbar button[aria-pressed=true]")?.textContent === "전체글" && document.querySelectorAll(".lounge-list-toolbar [aria-pressed]").length === 3',
  )
  assert.equal(
    await browser.evaluate(
      'document.querySelectorAll(".lounge-list-toolbar [aria-pressed]").length',
    ),
    3,
    'Administrators have one unified list, My stories and Trash',
  )
  assert.equal(
    await browser.evaluate(
      `[...document.querySelectorAll('.lounge-list-toolbar [aria-pressed]')].filter(node=>node.textContent==='전체글').length`,
    ),
    1,
  )
  await browser.wait(
    `!!document.querySelector('[data-thread-id="${browserSecretId}"]')`,
  )
  assert.equal(
    await browser.evaluate(
      `document.querySelector('[data-thread-id="${browserSecretId}"]').dataset.locked`,
    ),
    undefined,
    'Administrators can open private stories from the same unified list',
  )
  await browser.goto(`${base}/?category=contact&thread=${browserSecretId}`)
  await browser.wait('!!document.querySelector(".lounge-reply")')
  await browser.fill('#lounge-reply', 'Owner reply in private conversation')
  await browser.click('.lounge-reply button[type=submit]')
  await browser.wait(
    '!!document.querySelector(".lounge-messages li[data-owner=true]")',
  )
  assert.match(
    await browser.evaluate(
      'document.querySelector(".lounge-conversation header").textContent',
    ),
    /답변 완료/,
  )
  await assertPinnedReply()
  await capture('conversation-desktop')
  await browser.goto(`${base}/?category=contact&thread=${id}`)
  await browser.wait('!!document.querySelector(".lounge-reply")')
  await assertPinnedReply()
  await browser.evaluate(
    'document.querySelector(".lounge-conversation-scroll").scrollTop = 10000',
  )
  await assertPinnedReply()
  await browser.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  assert.equal(
    await browser.evaluate(
      'getComputedStyle(document.querySelector(".lounge-view")).animationName',
    ),
    'none',
  )
  await browser.send('Emulation.setEmulatedMedia', { features: [] })
  assert.deepEqual(browser.errors, [])
  console.log(
    'PASS browser: title-only list, deferred login/draft retention, unsaved close/Escape/back/cancel, deep links/focus, retry, mobile/keyboard, private access, delete/restore, owner roles and protected Lounge admin entry',
  )
} finally {
  if (browser) await browser.close()
  if (server && server.exitCode === null) {
    const exited = new Promise((resolve) => server.once('exit', resolve))
    server.kill()
    await exited
  }
  assert.match(database, /^lounge_verify_\d+_[a-f\d]{6}$/)
  await db.dropDatabase()
  await mongo.close()
}
