// Real captures and writes run only in a new disposable database, never portfolio.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import nextEnv from '@next/env'
import { MongoClient } from 'mongodb'
import { openTestBrowser, pause } from './helpers/browser.mjs'

nextEnv.loadEnvConfig(process.cwd())
assert.ok(process.env.MONGODB_URI, 'MongoDB configuration is required')
const database = `thumbnail_verify_${Date.now()}_${randomBytes(3).toString('hex')}`
const port = 3008,
  base = `http://localhost:${port}`
const code = randomBytes(24).toString('base64url')
const env = {
  ...process.env,
  MONGODB_DB: database,
  ADMIN_CODE: code,
  ADMIN_SESSION_SECRET: randomBytes(40).toString('base64url'),
  APP_ORIGIN: base,
}
const mongo = new MongoClient(process.env.MONGODB_URI, {
  serverSelectionTimeoutMS: 10000,
})
const db = mongo.db(database)
let server,
  browser,
  cookie = ''
const artifacts = '.next/thumbnail-verification'
async function api(body, authenticated = true, origin = base) {
  return fetch(`${base}/api/admin/thumbnails`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      ...(authenticated ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  })
}
try {
  await mongo.connect()
  assert.equal((await db.listCollections().toArray()).length, 0)
  server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-p', String(port)],
    { env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
  )
  let ready = false
  server.stdout.on('data', (chunk) => {
    if (String(chunk).includes('Ready')) ready = true
  })
  for (
    let count = 0;
    count < 100 && !ready && server.exitCode === null;
    count++
  )
    await pause(150)
  assert.ok(
    ready && server.exitCode === null,
    'Own production test server must start',
  )
  assert.equal((await api({ url: 'https://example.com' }, false)).status, 401)
  const login = await fetch(`${base}/api/admin/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ code }),
  })
  assert.equal(login.status, 200)
  cookie = login.headers.get('set-cookie').split(';')[0]
  assert.equal(
    (await api({ url: 'https://example.com' }, true, 'https://other.example'))
      .status,
    403,
  )
  assert.equal((await api({ url: 'http://169.254.169.254/' })).status, 422)
  assert.equal((await api({ url: 'http://127.0.0.1/' })).status, 422)
  assert.equal(
    (await api({ url: 'https://example.com', executablePath: 'untrusted' }))
      .status,
    400,
  )
  await db
    .collection('thumbnail_capture_leases')
    .insertOne({
      _id: 'capture',
      token: 'test',
      expiresAt: new Date(Date.now() + 60000),
    })
  assert.equal((await api({ url: 'https://example.com' })).status, 429)
  await db.collection('thumbnail_capture_leases').deleteOne({ _id: 'capture' })
  console.log(
    'PASS access: authentication, origin, private/metadata URLs, field whitelist and concurrent capture limit',
  )

  browser = await openTestBrowser({ skipEntrance: true })
  await browser.goto(`${base}/admin/login`)
  await browser.fill('input[type=password]', code)
  await browser.click('button[type=submit]')
  await browser.wait('!!document.querySelector(".cms-admin")')
  await browser.goto(`${base}/admin/projects`)
  await browser.wait('!!document.querySelector(".cms-thumbnail-capture")')
  await browser.fill('#cms-title', 'Thumbnail verification project')
  await browser.fill(
    '#cms-description',
    'Public screenshot and MongoDB persistence verification.',
  )
  await browser.fill('#cms-link', 'https://reown-eight.vercel.app/')
  await browser.fill('#cms-visibility', 'public')
  await browser.click('.cms-thumbnail-capture button')
  await browser.wait(
    'document.querySelector(".cms-thumbnail-capture button").disabled',
  )
  await browser.wait(
    '!document.querySelector(".cms-thumbnail-capture button").disabled',
    60000,
  )
  const thumbnail = await browser.evaluate(
    'document.querySelector("#cms-thumbnail").value',
  )
  assert.match(
    thumbnail,
    /^\/images\/project-thumbnails\/[a-f\d]{64}$/,
    await browser.evaluate(
      'document.querySelector(".cms-save-bar [role=status]").textContent',
    ),
  )
  assert.equal(
    await db.collection('projects').countDocuments(),
    0,
    'Capture alone must not save a project',
  )
  const imageResponse = await fetch(base + thumbnail)
  assert.equal(imageResponse.status, 200)
  assert.equal(imageResponse.headers.get('content-type'), 'image/jpeg')
  const image = Buffer.from(await imageResponse.arrayBuffer())
  assert.equal(image.readUInt16BE(0), 0xffd8)
  assert.match(imageResponse.headers.get('cache-control'), /immutable/)
  assert.equal(
    (
      await fetch(base + thumbnail, {
        headers: { 'If-None-Match': imageResponse.headers.get('etag') },
      })
    ).status,
    304,
  )
  const savedImage = await db
    .collection('project_thumbnails')
    .findOne({ _id: thumbnail.split('/').at(-1) })
  assert.ok(savedImage.createdAt instanceof Date)
  assert.deepEqual(Buffer.from(savedImage.image.buffer), image)
  assert.equal(
    await db.collection('thumbnail_capture_leases').countDocuments(),
    0,
  )
  await fs.mkdir(artifacts, { recursive: true })
  await fs.writeFile(`${artifacts}/captured.jpg`, image)
  await browser.evaluate(
    'document.querySelector(".cms-thumbnail").scrollIntoView({block:"center",behavior:"instant"})',
  )
  await browser.wait('document.querySelector(".cms-thumbnail")?.complete')
  assert.equal(
    await browser.evaluate(
      'document.querySelector(".cms-thumbnail").naturalWidth',
    ),
    1440,
  )
  assert.equal(
    await browser.evaluate(
      'document.querySelector(".cms-thumbnail").naturalHeight',
    ),
    900,
  )

  await browser.click('.cms-save-bar button[type=submit]')
  await browser.wait(
    'document.querySelector(".cms-save-bar [role=status]").textContent.includes("MongoDB")',
  )
  const project = await db
    .collection('projects')
    .findOne({ title: 'Thumbnail verification project' })
  assert.equal(project.thumbnail, thumbnail)
  await browser.goto(`${base}/admin/projects`)
  await browser.wait(
    `document.querySelector('#cms-thumbnail')?.value === '${thumbnail}'`,
  )
  assert.ok(
    (
      await fetch(`${base}/projects/${project.id}`).then((response) =>
        response.text(),
      )
    ).includes(thumbnail),
  )
  assert.ok(
    (
      await fetch(`${base}/?category=projects`).then((response) =>
        response.text(),
      )
    ).includes(thumbnail),
  )
  console.log(
    'PASS capture: actual public deployment, 1440x900 JPEG, MongoDB image storage, immutable response and project persistence after refresh',
  )

  await browser.fill('#cms-thumbnail', 'https://example.com/manual.png')
  const dismiss = browser.on('Page.javascriptDialogOpening', () => {
    void browser.send('Page.handleJavaScriptDialog', { accept: true })
  })
  await browser.click('.cms-save-bar button[type=button]')
  dismiss()
  await browser.wait(
    `document.querySelector('#cms-thumbnail').value === '${thumbnail}'`,
  )
  assert.equal(
    (await db.collection('projects').findOne({ id: project.id })).thumbnail,
    thumbnail,
  )
  await browser.evaluate(
    `window.originalThumbnailFetch = window.fetch; window.fetch = (url, options) => String(url).includes('/api/admin/thumbnails') ? Promise.resolve(new Response(JSON.stringify({ error: 'Capture temporarily unavailable' }), { status: 503 })) : window.originalThumbnailFetch(url, options)`,
  )
  await browser.click('.cms-thumbnail-capture button')
  await browser.wait(
    'document.querySelector(".cms-save-bar [role=status]").textContent.includes("temporarily unavailable")',
  )
  assert.equal(
    await browser.evaluate('document.querySelector("#cms-thumbnail").value'),
    thumbnail,
  )
  await browser.evaluate(
    'window.fetch = window.originalThumbnailFetch; delete window.originalThumbnailFetch',
  )
  await browser.viewport(390, 844)
  await browser.evaluate(
    'document.querySelector(".cms-thumbnail-capture").scrollIntoView({block:"center",behavior:"instant"})',
  )
  await pause(300)
  assert.ok(
    await browser.evaluate(
      'document.documentElement.scrollWidth <= innerWidth',
    ),
  )
  const screenshot = await browser.send('Page.captureScreenshot', {
    format: 'png',
  })
  await fs.writeFile(
    `${artifacts}/editor-mobile.png`,
    Buffer.from(screenshot.data, 'base64'),
  )
  await db
    .collection('admin_sessions')
    .updateMany({}, { $set: { expiresAt: new Date(0) } })
  assert.equal((await api({ url: 'https://example.com' })).status, 401)
  assert.equal(
    (await fetch(`${base}/images/project-thumbnails/invalid`)).status,
    404,
  )
  assert.deepEqual(browser.errors, [])
  console.log(
    'PASS editor: preview, cancel without project writes, failure preserves input, mobile layout and expired-session rejection',
  )
} finally {
  if (browser) await browser.close()
  if (server && server.exitCode === null) {
    const stopped = new Promise((resolve) => server.once('exit', resolve))
    server.kill()
    await stopped
  }
  assert.match(database, /^thumbnail_verify_\d+_[a-f\d]{6}$/)
  await db.dropDatabase()
  await mongo.close()
  console.log(
    'Disposable thumbnail verification database removed; operating projects were not modified',
  )
}
