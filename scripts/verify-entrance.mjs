// Read-only browser verification. No portfolio content or database writes.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import { openTestBrowser, pause } from './helpers/browser.mjs'

const base = process.env.PORTFOLIO_TEST_URL ?? 'http://localhost:3009/'
let server, b
try {
  if (!process.env.PORTFOLIO_TEST_URL) {
    server = spawn(
      process.execPath,
      ['node_modules/next/dist/bin/next', 'start', '-p', '3009'],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    let ready = false
    server.stdout.on('data', (chunk) => {
      if (String(chunk).includes('Ready')) ready = true
    })
    for (let i = 0; i < 100 && !ready && server.exitCode === null; i++)
      await pause(100)
    assert.ok(ready, 'Verification server must own port 3009')
  }
  b = await openTestBrowser()
  const { evaluate, wait, send, press, click, fill } = b
  const phase = () =>
    evaluate(
      `document.querySelector('.orb-experience')?.dataset.entrance??'done'`,
    )
  const reset = () =>
    evaluate(
      `sessionStorage.removeItem('portfolio:orb-entered');delete document.documentElement.dataset.orbEntered`,
    )
  const fresh = async () => {
    await reset()
    await b.goto(base)
    await wait(
      `document.querySelector('.orb-experience')?.dataset.entrance==='waiting'`,
    )
  }
  const complete = () =>
    wait(
      `!!document.querySelector('.orb-main-content')&&!document.querySelector('.orb-entry-overlay')`,
    )
  const ready = () =>
    wait(
      `['ready','fallback'].includes(document.querySelector('.orb-fluid')?.dataset.resource)`,
    )
  const wheel = async (selector, deltaY) => {
    const point = await evaluate(
      `(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/4}})()`,
    )
    await send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      ...point,
      deltaX: 0,
      deltaY,
    })
  }
  const observe = () =>
    evaluate(`(()=>{
    const root=document.querySelector('.orb-experience');window.entryPhases=[];window.entryMotion=[];window.entryFlight=null;window.entryCanvas=document.querySelector('.orb-webgl');window.entryNodes=[...document.querySelectorAll('.orb-node')];
    const bounds=()=>[document.querySelector('.orb-fluid'),...document.querySelectorAll('.orb-node')].map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}});
    const observer=new MutationObserver(()=>{entryPhases.push({phase:root.dataset.entrance??'done',time:performance.now()});if(!root.dataset.entrance)observer.disconnect()});observer.observe(root,{attributes:true,attributeFilter:['data-entrance']});
    function sample(){
      if(['approach','arrive'].includes(root.dataset.entrance)){
        const flight=document.querySelector('.orb-flight-orb'),r=flight.getBoundingClientRect(),anchor=document.querySelector('.orb-sphere').getBoundingClientRect(),animation=flight.getAnimations()[0];
        if(!window.entryFlight)window.entryFlight=animation;
        const orbitErrors=[...document.querySelectorAll('.orb-orbit')].map(node=>{const orbit=node.getBoundingClientRect();return Math.hypot(orbit.x+orbit.width/2-anchor.x-anchor.width/2,orbit.y+orbit.height/2-anchor.y-anchor.height/2)});
        const satellites=entryNodes.map(node=>{const rect=node.getBoundingClientRect();return {width:rect.width,distance:Math.hypot(rect.x+rect.width/2-anchor.x-anchor.width/2,rect.y+rect.height/2-anchor.y-anchor.height/2),opacity:+getComputedStyle(node).opacity}});
        entryMotion.push({phase:root.dataset.entrance,centerError:Math.hypot(r.x+r.width/2-anchor.x-anchor.width/2,r.y+r.height/2-anchor.y-anchor.height/2),orbitErrors,satellites,width:r.width,sameAnimation:animation===window.entryFlight});
      }
      if(root.dataset.entrance==='arrive')window.entryLastBounds=bounds();if(!root.dataset.entrance){window.entryDoneBounds=bounds();return}requestAnimationFrame(sample)
    }requestAnimationFrame(sample);
  })()`)
  const checkCenteredFlight = async () => {
    const samples = await evaluate('entryMotion')
    assert.ok(
      samples.some((sample) => sample.phase === 'approach') &&
        samples.some((sample) => sample.phase === 'arrive'),
    )
    assert.ok(
      samples.every((sample) => sample.centerError < 0.1),
      'Orb stays centered throughout approach and arrival',
    )
    assert.ok(
      samples.every((sample) =>
        sample.orbitErrors.every((error) => error < 0.1),
      ),
      'Every orbit stays centered through approach and arrival',
    )
    assert.ok(
      samples.every((sample) => sample.sameAnimation),
      'Arrival continues the same animation without a restart',
    )
    assert.ok(
      samples.every(
        (sample, index) =>
          !index || sample.width >= samples[index - 1].width - 0.1,
      ),
      'Orb grows continuously without shrinking at phase boundaries',
    )
    for (let slot = 0; slot < 6; slot++) {
      const path = samples.map((sample) => sample.satellites[slot]),
        first = path[0],
        last = path.at(-1)
      assert.ok(
        first.width < last.width * 0.45 &&
          first.distance < last.distance * 0.45,
        'Satellites start small near the shared scene center',
      )
      assert.ok(
        path.every(
          (node, index) =>
            !index ||
            (node.width >= path[index - 1].width - 0.1 &&
              node.distance >= path[index - 1].distance - 1),
        ),
        'Satellite approach grows and moves outward continuously',
      )
    }
    const order = Array.from({ length: 6 }, (_, slot) => ({
      slot,
      frame: samples.findIndex(
        (sample) => sample.satellites[slot].opacity > 0.05,
      ),
    })).sort((a, b) => a.frame - b.frame)
    assert.deepEqual(
      order.map((item) => item.slot),
      [0, 3, 5, 1, 4, 2],
      'Approaching satellites retain the diagonal star reveal order',
    )
  }
  await b.goto(base)
  await wait(
    `document.querySelector('.orb-experience')?.dataset.entrance==='waiting'`,
  )
  await ready()
  await pause(900)
  assert.equal(
    await phase(),
    'waiting',
    'Prepared resources must not start entry',
  )
  assert.equal(
    await evaluate(`!!document.querySelector('.orb-entry-skip')`),
    false,
  )
  await press('Escape')
  assert.equal(await phase(), 'waiting', 'Escape does not skip entry')
  assert.equal(
    await evaluate(`!!document.querySelector('.orb-entry-prompt')`),
    false,
    'No visible click-to-enter instruction',
  )
  assert.equal(
    await evaluate(`document.querySelector('.orb-main-content').inert`),
    true,
  )
  assert.equal(
    await evaluate(`document.querySelector('.orb-fluid').dataset.renderState`),
    'paused',
  )
  assert.equal(
    await evaluate(
      `document.querySelector('[role=combobox]').focus();document.activeElement.matches('[role=combobox]')`,
    ),
    false,
    'Main input is inert',
  )
  await observe()
  const started = Date.now()
  await evaluate(
    `for(let i=0;i<8;i++)document.querySelector('.orb-entry-start').click()`,
  )
  await complete()
  await pause(100)
  const elapsed = Date.now() - started
  assert.ok(
    elapsed >= 1500 && elapsed < 3500,
    `Normal sequence timing: ${elapsed}ms`,
  )
  const phases = await evaluate(`entryPhases.map(item=>item.phase)`)
  assert.deepEqual(phases, ['discover', 'approach', 'arrive', 'done'])
  await checkCenteredFlight()
  assert.equal(
    await evaluate(
      `entryCanvas===document.querySelector('.orb-webgl')&&entryNodes.every((node,index)=>node===document.querySelectorAll('.orb-node')[index])`,
    ),
    true,
  )
  const jump = await evaluate(
    `Math.max(...entryLastBounds.flatMap((before,index)=>Object.keys(before).map(key=>Math.abs(before[key]-entryDoneBounds[index][key]))))`,
  )
  assert.ok(jump < 3, `Entry-to-main geometry jump ${jump}px`)
  assert.equal(
    await evaluate(`sessionStorage.getItem('portfolio:orb-entered')`),
    '1',
  )
  assert.equal(
    await evaluate(`document.activeElement.className`),
    'orb-main-content',
  )
  assert.notEqual(await evaluate('document.body.style.overflow'), 'hidden')
  assert.equal(
    await evaluate(`document.querySelectorAll('.orb-webgl').length`),
    1,
  )
  await fill('[role=combobox]', 'Java')
  await wait(
    `document.querySelector('[role=listbox]')?.getAttribute('aria-busy')==='false'`,
  )
  await press('Enter')
  await wait(
    `document.querySelector('.orb-experience').dataset.category==='skills'`,
  )
  await click('.orb-sheet-close')
  await wait(`!document.querySelector('.orb-experience').dataset.category`)
  const point = await evaluate(
    `(()=>{const r=document.querySelector('#category-projects').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`,
  )
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  await pause(300)
  assert.equal(
    await evaluate(
      `document.querySelector('.orb-fluid').dataset.lightCategory`,
    ),
    'projects',
  )
  await b.goto(base)
  await complete()
  assert.equal(
    await evaluate(`document.documentElement.dataset.orbEntered`),
    'true',
  )
  assert.equal(
    await evaluate(`!!document.querySelector('.orb-entry-overlay')`),
    false,
  )
  console.log(
    'PASS first visit: wait, one start, discovery/approach/arrival, actual canvas/node continuity, geometry, focus, scroll unlock, search/hover and session refresh',
  )

  await ready()
  await wheel('.orb-fluid', -120)
  await pause(100)
  assert.equal(
    await phase(),
    'done',
    'Upward wheel leaves the main screen alone',
  )
  await fill('[role=combobox]', 'Java')
  await wait(
    `document.querySelector('[role=listbox]')?.getAttribute('aria-busy')==='false'`,
  )
  await wheel('[role=combobox]', 120)
  await wheel('.orb-fluid', 120)
  await pause(100)
  assert.equal(
    await phase(),
    'done',
    'Search input/results retain scrolling instead of leaving home',
  )
  await press('Escape')
  await evaluate(`document.querySelector('[role=combobox]').blur()`)
  await pause(100)
  await click('#category-projects')
  await wait(
    `document.querySelector('.orb-experience').dataset.category==='projects'`,
  )
  await pause(750)
  await wheel('.orb-sheet-scroll', 120)
  await wait(
    `document.querySelector('.orb-experience').classList.contains('orb-state-expanded')`,
  )
  assert.equal(
    await phase(),
    'done',
    'Panel wheel still expands the sheet instead of retreating',
  )
  await click('.orb-sheet-close')
  await wait(`!document.querySelector('.orb-experience').dataset.category`)
  await pause(800)
  await evaluate(`(()=>{
    const root=document.querySelector('.orb-experience');window.departurePhases=[];window.departureFrames=[];window.departureCanvas=document.querySelector('.orb-webgl');
    const observer=new MutationObserver(()=>{departurePhases.push(root.dataset.entrance??'done');if(root.dataset.entrance==='waiting')observer.disconnect()});observer.observe(root,{attributes:true,attributeFilter:['data-entrance']});
    function sample(){if(root.dataset.entrance==='depart'){const r=document.querySelector('.orb-flight-orb').getBoundingClientRect(),a=document.querySelector('.orb-sphere').getBoundingClientRect();const orbitErrors=[...document.querySelectorAll('.orb-orbit')].map(node=>{const o=node.getBoundingClientRect();return Math.hypot(o.x+o.width/2-a.x-a.width/2,o.y+o.height/2-a.y-a.height/2)});departureFrames.push({width:r.width,error:Math.hypot(r.x+r.width/2-a.x-a.width/2,r.y+r.height/2-a.y-a.height/2),orbitErrors})}if(root.dataset.entrance!=='waiting')requestAnimationFrame(sample)}requestAnimationFrame(sample)
  })()`)
  await wheel('.orb-fluid', 120)
  await wait(
    `document.querySelector('.orb-experience').dataset.entrance==='depart'`,
  )
  await send('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: 20,
    y: 150,
    deltaX: 0,
    deltaY: 180,
  })
  assert.equal(
    await evaluate(`document.querySelector('.orb-main-content').inert`),
    true,
  )
  await wait(
    `document.querySelector('.orb-experience').dataset.entrance==='waiting'`,
  )
  assert.deepEqual(await evaluate('departurePhases'), ['depart', 'waiting'])
  assert.equal(
    await evaluate(
      `departureFrames.length>3&&departureFrames.every((f,i)=>f.error<.1&&(!i||f.width<=departureFrames[i-1].width+.1))`,
    ),
    true,
    'Departure shrinks continuously at a fixed center',
  )
  assert.equal(
    await evaluate(
      `departureFrames.every(frame=>frame.orbitErrors.every(error=>error<.1))`,
    ),
    true,
    'All orbits retreat toward the sphere center, without side drift',
  )
  await wait(`document.activeElement.className==='orb-entry-start'`)
  assert.equal(
    await evaluate(`sessionStorage.getItem('portfolio:orb-entered')`),
    null,
  )
  assert.equal(
    await evaluate(`document.querySelector('[role=combobox]').value`),
    '',
  )
  await pause(250)
  assert.equal(
    await phase(),
    'waiting',
    'Returning waits for another explicit click',
  )
  await click('.orb-entry-start')
  await complete()
  assert.equal(
    await evaluate(`departureCanvas===document.querySelector('.orb-webgl')`),
    true,
    'Wheel return and entry reuse the live canvas',
  )
  await b.goto(base)
  await complete()
  await ready()
  await wheel('.orb-fluid', 120)
  await wait(
    `document.querySelector('.orb-experience').dataset.entrance==='waiting'`,
  )
  await b.goto(base)
  await wait(
    `document.querySelector('.orb-experience').dataset.entrance==='waiting'`,
  )
  await ready()
  await click('.orb-entry-start')
  await complete()
  console.log(
    'PASS downward wheel: centered continuous retreat, one return per gesture, waiting/focus, repeat entry, refresh, search protection and panel scrolling',
  )

  await reset()
  await b.goto(new URL('/projects/2', base).href)
  await wait(`!!document.querySelector('.orb-detail-back')`)
  assert.equal(
    await evaluate(`!!document.querySelector('.orb-entry-overlay')`),
    false,
  )
  await click('.orb-detail-back')
  await wait(
    `document.querySelector('.orb-experience')?.dataset.category==='projects'`,
  )
  assert.equal(
    await evaluate(`!!document.querySelector('.orb-entry-overlay')`),
    false,
  )
  await click('.orb-sheet-close')
  await wait(`!document.querySelector('.orb-experience').dataset.category`)
  await evaluate('history.back()')
  await wait(
    `document.querySelector('.orb-experience')?.dataset.category==='projects'`,
  )
  assert.equal(
    await evaluate(`!!document.querySelector('.orb-entry-overlay')`),
    false,
  )
  await reset()
  await b.goto(new URL('/notes/portfolio-interactions', base).href)
  await wait(`!!document.querySelector('.orb-note-detail')`)
  assert.equal(
    await evaluate(`!!document.querySelector('.orb-entry-overlay')`),
    false,
  )
  console.log(
    'PASS direct project/Note links, category bypass, internal return and browser Back',
  )

  for (const width of [1024, 768, 390]) {
    await b.viewport(width, 844)
    await fresh()
    await ready()
    await observe()
    if (width === 390) {
      await send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: 35, y: 400 }],
      })
      await send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      })
    } else await press(width === 1024 ? 'Enter' : ' ')
    await complete()
    assert.equal(
      await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),
      true,
    )
    assert.deepEqual(await evaluate(`entryPhases.map(item=>item.phase)`), [
      'discover',
      'approach',
      'arrive',
      'done',
    ])
    await checkCenteredFlight()
  }
  await b.viewport(1440, 900)
  await fresh()
  await ready()
  await click('.orb-entry-start')
  await wait(
    `document.querySelector('.orb-experience').dataset.entrance==='approach'`,
  )
  await b.viewport(390, 844)
  await complete()
  const resized = await evaluate(
    `(()=>{const r=document.querySelector('.orb-fluid').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`,
  )
  await b.goto(base)
  await complete()
  const returned = await evaluate(
    `(()=>{const r=document.querySelector('.orb-fluid').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`,
  )
  for (const key of Object.keys(resized))
    assert.ok(Math.abs(resized[key] - returned[key]) < 1)
  console.log(
    'PASS 1024/768/390: Enter/Space/touch, no overflow and resize during flight lands at the real responsive layout',
  )

  const held = []
  await send('Network.enable')
  await send('Network.setCacheDisabled', { cacheDisabled: true })
  const stop = b.on('Fetch.requestPaused', (event) => held.push(event))
  const hold = async () => {
    held.length = 0
    await reset()
    await send('Fetch.enable', {
      patterns: [{ urlPattern: '*/images/iridescent-orb.png*' }],
    })
    await send('Page.navigate', { url: base })
    await wait(
      `document.querySelector('.orb-experience')?.dataset.entrance==='waiting'`,
    )
    await wait(
      `document.querySelector('.orb-fluid')?.dataset.resource==='pending'`,
    )
  }
  const release = async (fail = false) => {
    for (const event of held.splice(0))
      await send(fail ? 'Fetch.failRequest' : 'Fetch.continueRequest', {
        requestId: event.requestId,
        ...(fail ? { errorReason: 'Failed' } : {}),
      })
    await send('Fetch.disable')
  }
  await hold()
  assert.ok(held.length)
  await click('.orb-entry-start')
  await pause(800)
  assert.equal(await phase(), 'discover')
  assert.equal(
    await evaluate(`document.querySelector('.orb-main-content').inert`),
    true,
  )
  await release()
  await complete()
  await hold()
  await click('.orb-entry-start')
  await wait(
    `document.querySelector('.orb-experience')?.dataset.entrance==='error'`,
    12000,
  )
  assert.ok(
    await evaluate(
      `document.querySelector('.orb-entry-status').textContent.includes('지연')`,
    ),
  )
  await release()
  await ready()
  await pause(250)
  assert.equal(
    await phase(),
    'error',
    'A late response after timeout does not admit the user silently',
  )
  await click('.orb-entry-status button')
  await complete()
  await hold()
  await click('.orb-entry-start')
  await release(true)
  await wait(
    `document.querySelector('.orb-experience')?.dataset.entrance==='error'`,
  )
  assert.equal(
    await evaluate(`document.querySelector('.orb-main-content').inert`),
    true,
  )
  await click('.orb-entry-status button')
  await complete()
  stop()
  await send('Network.setCacheDisabled', { cacheDisabled: false })
  console.log(
    'PASS real image loading: delayed preparation holds discovery, failure exposes error/retry and retry recovers',
  )

  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  await fresh()
  await ready()
  await observe()
  const reducedStart = Date.now()
  await press('Enter')
  await complete()
  assert.ok(Date.now() - reducedStart < 1200)
  assert.deepEqual(await evaluate(`entryPhases.map(item=>item.phase)`), [
    'discover',
    'arrive',
    'done',
  ])
  const reducedReturn = Date.now()
  await wheel('.orb-fluid', 120)
  await wait(
    `document.querySelector('.orb-experience').dataset.entrance==='waiting'`,
  )
  assert.ok(
    Date.now() - reducedReturn < 1200,
    'Reduced motion returns with a short fade',
  )
  await click('.orb-entry-start')
  await complete()
  await send('Emulation.setEmulatedMedia', { features: [] })
  const fallbackScript = await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl'?null:original.call(this,type,...args)}})()`,
  })
  await fresh()
  await wait(
    `document.querySelector('.orb-fluid')?.dataset.resource==='fallback'`,
  )
  await observe()
  await click('.orb-entry-start')
  await complete()
  assert.equal(
    await evaluate(`document.querySelector('.orb-fluid').dataset.renderer`),
    'fallback',
  )
  assert.deepEqual(await evaluate(`entryPhases.map(item=>item.phase)`), [
    'discover',
    'arrive',
    'done',
  ])
  await wheel('.orb-fluid', 120)
  await wait(
    `document.querySelector('.orb-experience').dataset.entrance==='waiting'`,
  )
  await click('.orb-entry-start')
  await complete()
  await send('Page.removeScriptToEvaluateOnNewDocument', {
    identifier: fallbackScript.identifier,
  })
  assert.deepEqual(b.errors, [])
  await fs.mkdir('.next/entrance-verification', { recursive: true })
  await fs.writeFile(
    '.next/entrance-verification/result.json',
    JSON.stringify(
      {
        passed: true,
        normalDuration: elapsed,
        maximumLandingJump: jump,
        widths: [1440, 1024, 768, 390],
      },
      null,
      2,
    ),
  )
  console.log(
    'PASS reduced-motion, WebGL static fallback, cleanup and no browser exceptions',
  )
} finally {
  if (b) await b.close()
  if (server) server.kill()
}
