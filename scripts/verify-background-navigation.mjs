// Every database write is confined to a disposable verification database.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import nextEnv from '@next/env'
import { MongoClient } from 'mongodb'
import { openTestBrowser, pause } from './helpers/browser.mjs'

nextEnv.loadEnvConfig(process.cwd())
assert.ok(process.env.MONGODB_URI, 'MONGODB_URI is required')
const database = `navigation_verify_${Date.now()}_${randomBytes(3).toString('hex')}`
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
let server, b
try {
  await mongo.connect()
  const migration = spawn(process.execPath, ['scripts/migrate-content.mjs'], {
    env,
    windowsHide: true,
    stdio: 'ignore',
  })
  assert.equal(
    await new Promise((resolve) => migration.once('exit', resolve)),
    0,
  )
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
  b = await openTestBrowser({ skipEntrance: true })
  const { evaluate, wait, send, press, fill } = b
  const mouse = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      button: 'left',
      clickCount: 1,
      x,
      y,
    })
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      button: 'left',
      clickCount: 1,
      x,
      y,
    })
  }
  const point = (selector) =>
    evaluate(
      `(()=>{const n=document.querySelector(${JSON.stringify(selector)});n.scrollIntoView({block:'center',behavior:'instant'});const r=n.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`,
    )
  const click = async (selector) => {
    const p = await point(selector)
    await mouse(p.x, p.y)
  }
  const background = () => mouse(2, 200)
  const category = () =>
    evaluate(
      `document.querySelector('.orb-experience')?.dataset.category??null`,
    )
  const open = async (name, view = 'partial') => {
    await b.goto(`${base}/?category=${name}&view=${view}`)
    await wait(
      `document.querySelector('.orb-experience')?.dataset.category===${JSON.stringify(name)}`,
    )
    await pause(800)
  }
  const home = () =>
    wait(
      `!!document.querySelector('.orb-experience')&&!document.querySelector('.orb-experience').dataset.category`,
    )
  const confirm = async (action, accept) => {
    const count = b.dialogs.length,
      pending = action()
    for (let i = 0; i < 100 && b.dialogs.length === count; i++) await pause(30)
    assert.equal(
      b.dialogs[count]?.type,
      'confirm',
      'Dirty navigation asks once',
    )
    await send('Page.handleJavaScriptDialog', { accept })
    await pending
    await pause(120)
    assert.equal(b.dialogs.length, count + 1)
  }
  for (const width of [1440, 390]) {
    await b.viewport(width, 844)
    for (const name of ['projects', 'notes', 'skills', 'journey'])
      for (const view of ['partial', 'expanded']) {
        await open(name, view)
        await click('.orb-sheet-heading')
        assert.equal(
          await category(),
          name,
          'Heading/container padding must be protected',
        )
        await background()
        await home()
        await wait(`document.activeElement.id==='category-${name}'`)
        assert.equal(await evaluate('location.search'), '')
      }
    await open('about')
    await click('.orb-about-lead')
    assert.equal(await category(), 'about')
    await background()
    await home()
    await wait(`document.activeElement.id==='category-about'`)
    console.log(
      `PASS ${width}: partial/expanded background, protected content, About and satellite focus`,
    )
  }
  await b.viewport(1440, 900)
  await b.goto(base)
  await wait(`!!document.querySelector('#category-projects')`)
  await click('#category-projects')
  await pause(100)
  assert.equal(
    await category(),
    'projects',
    'The opening click cannot dismiss the sheet',
  )
  await pause(750)
  await click('#category-notes')
  await pause(800)
  assert.equal(await category(), 'notes', 'Another satellite switches normally')
  // Drag out of content and drag across background must both keep the panel open.
  const p = await point('.orb-sheet-heading')
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    button: 'left',
    clickCount: 1,
    ...p,
  })
  await send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    button: 'left',
    buttons: 1,
    x: 2,
    y: 200,
  })
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    button: 'left',
    clickCount: 1,
    x: 2,
    y: 200,
  })
  assert.equal(await category(), 'notes')
  await evaluate('getSelection().removeAllRanges()')
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    button: 'left',
    clickCount: 1,
    x: 2,
    y: 200,
  })
  await send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    button: 'left',
    buttons: 1,
    x: 2,
    y: 270,
  })
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    button: 'left',
    clickCount: 1,
    x: 2,
    y: 270,
  })
  assert.equal(await category(), 'notes')
  await evaluate(
    `(()=>{const r=document.createRange();r.selectNodeContents(document.querySelector('#orb-sheet-title'));getSelection().removeAllRanges();getSelection().addRange(r)})()`,
  )
  await background()
  assert.equal(
    await category(),
    'notes',
    'Clearing a selection cannot navigate',
  )
  await evaluate('getSelection().removeAllRanges()')
  const orb = await point('.orb-sphere')
  await mouse(orb.x, orb.y)
  await home()
  console.log(
    'PASS exact hit areas: initial click, satellite switch, Orb, selection and mouse drags',
  )

  for (const view of ['partial', 'expanded']) {
    await open('projects', view)
    if (view === 'expanded') {
      await evaluate(
        `document.querySelectorAll('.orb-sheet-filters button')[1].click()`,
      )
      await fill('.orb-sheet-filters select', 'Oldest')
      await evaluate(
        `const s=document.querySelector('.orb-sheet-scroll');s.scrollTop=120;const p=new URLSearchParams(location.search);p.set('page','2');history.replaceState(history.state,'','/?'+p)`,
      )
    }
    const selector = '.project-card[aria-hidden="false"]'
    const href = await evaluate(
      `document.querySelector(${JSON.stringify(selector)}).pathname`,
    )
    await b.click(selector)
    await wait(
      `location.pathname===${JSON.stringify(href)}&&!!document.querySelector('.orb-detail-shell')`,
    )
    await wait(`!!history.state?.portfolioExploreDetail`)
    const saved = await evaluate(
      `JSON.parse(sessionStorage.getItem('orb-explore-return'))`,
    )
    await click('.orb-detail-heading')
    assert.equal(await evaluate('location.pathname'), href)
    if (view === 'expanded') await press('Escape')
    else await background()
    await pause(190)
    await background()
    await wait(
      `document.querySelector('.orb-sheet')?.dataset.view===${JSON.stringify(view)}`,
    )
    await pause(850)
    assert.equal(
      await category(),
      'projects',
      'One gesture returns only one level',
    )
    assert.equal(await evaluate('location.pathname+location.search'), saved.url)
    assert.equal(
      await evaluate('document.activeElement.getAttribute("href")'),
      href,
    )
    if (view === 'expanded') {
      assert.equal(
        await evaluate(
          `document.querySelector('.orb-sheet-filters select').value`,
        ),
        'Oldest',
      )
      assert.ok(
        Math.abs(
          (await evaluate(
            `document.querySelector('.orb-sheet-scroll').scrollTop`,
          )) - saved.scrollTop,
        ) < 3,
      )
    }
    await background()
    await home()
    await evaluate('history.back()')
    await wait(
      `document.querySelector('.orb-experience')?.dataset.category==='projects'`,
    )
    await pause(850)
    assert.equal(
      await evaluate(`document.querySelector('.orb-sheet').dataset.view`),
      view,
    )
  }
  await open('notes', 'expanded')
  const note = await evaluate(
    `document.querySelector('.orb-note-link').pathname`,
  )
  await click('.orb-note-link')
  await wait(`location.pathname===${JSON.stringify(note)}`)
  await background()
  await wait(
    `document.querySelector('.orb-experience')?.dataset.category==='notes'`,
  )
  await wait(
    `document.activeElement.getAttribute('href')===${JSON.stringify(note)}`,
  )
  await pause(800)
  await background()
  await home()
  // A stale saved parent must not be reused by a new direct entry.
  await b.goto(`${base}/projects/2`)
  await wait(`!!document.querySelector('.orb-detail-back')`)
  await press('Escape')
  await wait(`document.querySelector('.orb-sheet')?.dataset.view==='expanded'`)
  assert.equal(
    await evaluate('location.search'),
    '?category=projects&view=expanded',
  )
  console.log(
    'PASS details: partial/expanded return, filter/sort/page/scroll/focus restoration, one level per click, Notes, direct-entry fallback and browser Back',
  )

  await b.viewport(390, 844)
  await open('projects')
  await send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 2, y: 150 }],
  })
  await send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: 2, y: 230 }],
  })
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  assert.equal(await category(), 'projects')
  await send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 2, y: 150 }],
  })
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await home()
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  await open('notes')
  await background()
  await home()
  await send('Emulation.setEmulatedMedia', { features: [] })
  console.log('PASS mobile tap versus scroll, and reduced-motion dismissal')

  await b.viewport(1440, 900)
  await b.goto(`${base}/admin/login`)
  await fill('input[type=password]', code)
  await b.click('button[type=submit]')
  await wait(`!!document.querySelector('.cms-admin')`)
  await b.goto(`${base}/projects/1`)
  await wait(`!!document.querySelector('.cms-detail-tools')`)
  await b.click('.cms-detail-tools button')
  await wait(`!!document.querySelector('dialog[open]')`)
  await background()
  assert.equal(await evaluate(`!!document.querySelector('dialog[open]')`), true)
  await press('Escape')
  await wait(`!document.querySelector('dialog[open]')`)
  assert.equal(await evaluate('location.pathname'), '/projects/1')
  await open('contact')
  await b.click('.lounge-new')
  await fill('#lounge-title', 'Unsaved navigation fixture')
  await fill('#lounge-body', 'Never publish this draft')
  await confirm(background, false)
  assert.equal(
    await evaluate(`document.querySelector('#lounge-title').value`),
    'Unsaved navigation fixture',
  )
  await confirm(() => press('Escape'), false)
  await pause(800)
  await confirm(background, true)
  await wait(`!!document.querySelector('.lounge-list')`)
  assert.equal(await category(), 'contact')
  assert.equal(
    await db
      .collection('lounge_threads')
      .countDocuments({ title: 'Unsaved navigation fixture' }),
    0,
  )
  await pause(800)
  await background()
  await home()
  assert.deepEqual(b.errors, [])
  console.log(
    'PASS native topmost dialog, Escape isolation, dirty draft confirm/cancel/preservation and one-level Lounge return; no published content changed',
  )
} finally {
  if (b) await b.close()
  if (server) {
    server.kill()
    await new Promise((resolve) =>
      server.exitCode !== null ? resolve() : server.once('exit', resolve),
    )
  }
  assert.match(database, /^navigation_verify_\d+_[a-f0-9]{6}$/)
  await db.dropDatabase()
  await mongo.close()
}
