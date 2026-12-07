// Local, read-only visual/interaction checks. No database writes.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import { openTestBrowser, pause } from './helpers/browser.mjs'

const base = process.env.PORTFOLIO_TEST_URL ?? 'http://localhost:3010/'
let server, b
try {
  if (!process.env.PORTFOLIO_TEST_URL) {
    server = spawn(
      process.execPath,
      ['node_modules/next/dist/bin/next', 'start', '-p', '3010'],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    let ready = false
    server.stdout.on('data', (chunk) => {
      if (String(chunk).includes('Ready')) ready = true
    })
    for (let i = 0; i < 100 && !ready && server.exitCode === null; i++)
      await pause(100)
    assert.ok(ready, 'Preview verification server owns its port')
  }
  b = await openTestBrowser({ skipEntrance: true })
  await b.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(()=>{
    window.captureFrames=0;
    for(const method of ['drawArrays','drawElements']){
      const original=WebGLRenderingContext.prototype[method];
      WebGLRenderingContext.prototype[method]=function(...args){
        const program=this.getParameter(this.CURRENT_PROGRAM),mode=program&&this.getUniformLocation(program,'uMode');
        if(method==='drawElements'&&window.glassOverrides&&this.getUniformLocation(program,'uGlassIor'))for(const [name,value] of Object.entries(glassOverrides))this.uniform1f(this.getUniformLocation(program,name),value);
        const orbital=mode!==null,ignore=orbital&&window.ignoreOrbitalDepth;
        if(ignore)this.disable(this.DEPTH_TEST);
        const result=original.apply(this,args);
        if(orbital&&window.captureOrbit&&method==='drawArrays'&&this.getUniform(program,mode)===2&&this.getUniform(program,this.getUniformLocation(program,'uPhase'))===2){
          window.orbitPixels=new Uint8Array(this.canvas.width*this.canvas.height*4);
          this.readPixels(0,0,this.canvas.width,this.canvas.height,this.RGBA,this.UNSIGNED_BYTE,orbitPixels);captureFrames++;
        }
        if(ignore)this.enable(this.DEPTH_TEST);
        return result;
      }
    }
  })()`,
  })
  const url = new URL('/beta', base).href
  const ready = () =>
    b.wait(
      `document.querySelector('.orbit-preview-stage')?.dataset.status==='ready'`,
    )
  const time = () =>
    b.evaluate(
      `+document.querySelector('.orbit-preview-stage').dataset.orbitTime`,
    )
  const categoryIds = [
    'projects',
    'skills',
    'journey',
    'notes',
    'about',
    'contact',
  ]
  await b.viewport(1440, 1000)
  await b.goto(new URL('/', base).href)
  await b.wait(`document.querySelectorAll('.orb-node').length===6`)
  const categories = await b.evaluate(
    `[...document.querySelectorAll('.orb-node')].map(node=>({id:node.id.replace('category-',''),label:node.textContent.trim()}))`,
  )
  assert.deepEqual(
    categories.map((item) => item.id).sort(),
    [...categoryIds].sort(),
    'The public main screen exposes all six stable category IDs',
  )
  await b.wait(
    `!document.querySelector('.orb-experience').hasAttribute('data-entrance')`,
  )
  const betaEntrance = () =>
    b.evaluate(
      `(()=>{const link=document.querySelector('.orb-beta-link'),orb=document.querySelector('.orb-sphere').getBoundingClientRect(),r=link.getBoundingClientRect();return{href:link.pathname,right:r.right,left:r.left,top:r.top,bottom:r.bottom,diameter:r.width,upperRight:r.x+r.width/2>orb.x+orb.width/2&&r.y+r.height/2<orb.y+orb.height/2,category:link.matches('.orb-node'),blocked:!!link.closest('[inert]'),overlap:[...document.querySelectorAll('.orb-node')].some(node=>{const s=node.getBoundingClientRect();return r.left<s.right&&r.right>s.left&&r.top<s.bottom&&r.bottom>s.top})}})()`,
    )
  let beta = await betaEntrance()
  assert.equal(beta.href, '/beta')
  assert.equal(beta.upperRight, true)
  assert.equal(beta.category, false)
  assert.equal(beta.blocked, false)
  assert.equal(beta.overlap, false)
  assert.ok(
    beta.diameter >= 44 && beta.diameter < 90,
    'The separate beta sphere is small but remains an accessible click target',
  )
  await b.evaluate(`document.querySelector('.orb-beta-link').focus()`)
  await b.press('Enter')
  await ready()
  assert.equal(
    await b.evaluate('location.pathname'),
    '/beta',
    'The main beta sphere supports keyboard navigation',
  )
  await b.goto(new URL('/orbit-preview', base).href)
  await ready()
  assert.equal(
    await b.evaluate('location.pathname'),
    '/beta',
    'The previous preview address redirects to beta',
  )
  await b.wait(
    `[...document.querySelectorAll('.orbit-preview-satellite')].every(node=>node.dataset.positioned==='true')`,
  )
  assert.equal(
    await b.evaluate(
      `document.querySelector('.orbit-preview-stage').dataset.composition`,
    ),
    'ambient',
  )
  const fixedScene = () =>
    b.evaluate(
      `(()=>{const gl=document.querySelector('canvas').getContext('webgl'),p=gl.getParameter(gl.CURRENT_PROGRAM);return{softness:gl.getUniform(p,gl.getUniformLocation(p,'uOrbitSoftness')),times:[0,1,2].flatMap(i=>Array.from(gl.getUniform(p,gl.getUniformLocation(p,'uOrbitalTimes'+i)))),links:[...document.querySelectorAll('.orbit-preview-satellite')].map(n=>{const r=n.getBoundingClientRect();return{id:n.dataset.category,x:r.x,y:r.y,occluded:n.dataset.occluded}})}})()`,
    )
  const fixedBefore = await fixedScene()
  await pause(400)
  const fixedAfter = await fixedScene()
  assert.equal(
    fixedAfter.softness,
    1,
    'The new experiment uses the pale main-scene orbit appearance',
  )
  assert.deepEqual(
    fixedAfter.links,
    fixedBefore.links,
    'All category labels stay anchored while the 3D satellites orbit',
  )
  assert.ok(
    fixedAfter.times.every((value, i) => value > fixedBefore.times[i] + 0.01),
  )
  await b.evaluate(
    `window.fixedCanvas=document.querySelector('canvas');document.querySelector('.orbit-preview-satellite').focus();true`,
  )
  const focusedBefore = await fixedScene()
  await pause(350)
  const focusedAfter = await fixedScene()
  assert.ok(
    focusedAfter.times.every(
      (value, i) => value > focusedBefore.times[i] + 0.01,
    ),
    'A fixed category focus does not pause any decorative 3D satellite',
  )
  await b.evaluate('document.activeElement.blur()')
  await b.click('.orbit-preview-controls button:nth-child(3)')
  await pause(450)
  assert.deepEqual(
    (await fixedScene()).links,
    fixedBefore.links,
    'Camera rotation does not carry the fixed category labels along',
  )
  await fs.mkdir('.next/orbit-preview', { recursive: true })
  await screenshot('ambient-glass')
  await b.click('.orbit-preview-materials button:nth-child(2)')
  await pause(120)
  await screenshot('ambient-pearl')
  await b.click('.orbit-preview-materials button:first-child')
  await b.click('.orbit-preview-compositions button:nth-child(2)')
  await b.wait(
    `document.querySelector('.orbit-preview-stage').dataset.composition==='orbit'&&(()=>{const gl=document.querySelector('canvas').getContext('webgl'),p=gl.getParameter(gl.CURRENT_PROGRAM);return gl.getUniform(p,gl.getUniformLocation(p,'uOrbitSoftness'))===0})()`,
  )
  assert.equal(
    await b.evaluate(`fixedCanvas===document.querySelector('canvas')`),
    true,
    'Switching comparison modes reuses the running 3D renderer',
  )
  console.log(
    'PASS pale orbit experiment: six fixed categories, independent decorative motion, camera separation and same-canvas comparison',
  )
  // Start optical pixel comparisons with an exact default camera, independently
  // of the preceding camera-interaction test's smoothing tail.
  await b.goto(url)
  await ready()
  await b.click('.orbit-preview-compositions button:nth-child(2)')
  await b.wait(
    `document.querySelector('.orbit-preview-stage').dataset.composition==='orbit'&&(()=>{const gl=document.querySelector('canvas').getContext('webgl'),p=gl.getParameter(gl.CURRENT_PROGRAM);return gl.getUniform(p,gl.getUniformLocation(p,'uOrbitSoftness'))===0})()`,
  )
  await b.wait(
    `[...document.querySelectorAll('.orbit-preview-satellite')].length===6&&[...document.querySelectorAll('.orbit-preview-satellite')].every(node=>Number.isFinite(Number(node.dataset.orbitTime)))`,
  )
  const links = await b.evaluate(
    `[...document.querySelectorAll('.orbit-preview-satellite')].map(node=>({id:node.dataset.category,label:node.textContent.trim(),aria:node.getAttribute('aria-label'),href:node.href,marker:Number(node.dataset.markerIndex)}))`,
  )
  assert.equal(
    links.length,
    6,
    'Each category appears once, without duplicate satellite links',
  )
  assert.deepEqual(links.map((item) => item.id).sort(), [...categoryIds].sort())
  assert.deepEqual(
    links.map((item) => item.marker).sort((a, b) => a - b),
    [0, 2, 4, 6, 8, 10],
  )
  for (const category of categories) {
    const link = links.find((item) => item.id === category.id),
      destination = new URL(link.href)
    assert.ok(
      link.label.includes(category.label) &&
        link.aria === `${category.label} 카테고리 열기`,
      'Preview labels reuse the published CMS category names',
    )
    assert.equal(destination.origin, new URL(base).origin)
    assert.equal(destination.pathname, '/')
    assert.equal(destination.searchParams.get('category'), category.id)
    assert.ok(
      [null, 'partial'].includes(destination.searchParams.get('view')),
      'Category links preserve the standard partial-panel entry',
    )
  }
  const visibleSatellite = () =>
    b.evaluate(
      `(()=>{const node=[...document.querySelectorAll('.orbit-preview-satellite')].find(node=>{const r=node.getBoundingClientRect();return node.dataset.occluded==='false'&&getComputedStyle(node).visibility!=='hidden'&&r.width>0&&r.height>0});if(!node)return null;const r=node.getBoundingClientRect();return{id:node.dataset.category,marker:Number(node.dataset.markerIndex),x:r.x+r.width/2,y:r.y+r.height/2}})()`,
    )
  const satelliteClocks = () =>
    b.evaluate(
      `(()=>{const gl=document.querySelector('.orbit-preview-stage canvas').getContext('webgl'),program=gl.getParameter(gl.CURRENT_PROGRAM);return{time:+document.querySelector('.orbit-preview-stage').dataset.orbitTime,links:[...document.querySelectorAll('.orbit-preview-satellite')].map(node=>{const rect=node.getBoundingClientRect();return{id:node.dataset.category,marker:Number(node.dataset.markerIndex),time:+node.dataset.orbitTime,x:rect.x+rect.width/2,y:rect.y+rect.height/2}}),gpu:[0,1,2].flatMap(index=>Array.from(gl.getUniform(program,gl.getUniformLocation(program,'uOrbitalTimes'+index))))}})()`,
    )
  function assertContinuousHover(before, after, target) {
    assert.ok(
      after.time > before.time + 0.01,
      'The overall orbit clock continues during hover',
    )
    for (const previous of before.links) {
      const current = after.links.find((item) => item.id === previous.id)
      assert.ok(
        current.time > previous.time + 0.01,
        'Hover leaves every category satellite clock running',
      )
      assert.ok(
        Math.abs(current.time - after.gpu[current.marker]) < 0.002,
        'Hovering DOM marker stays synchronized with its refracted copy',
      )
    }
    assert.ok(
      after.gpu.every((value, index) => value > before.gpu[index] + 0.01),
      'All twelve 3D marker clocks continue during hover',
    )
    const previous = before.links.find((item) => item.id === target.id),
      current = after.links.find((item) => item.id === target.id)
    assert.ok(
      Math.hypot(current.x - previous.x, current.y - previous.y) > 0.01,
      'The hovered category position keeps advancing along its orbit',
    )
  }
  function assertIndependentPause(before, after, target) {
    assert.ok(
      after.time > before.time + 0.01,
      'The overall orbit clock continues while one category is held',
    )
    for (const previous of before.links) {
      const current = after.links.find((item) => item.id === previous.id)
      if (previous.id === target.id)
        assert.ok(
          Math.abs(current.time - previous.time) < 0.002,
          'Only the interacted category clock pauses',
        )
      else
        assert.ok(
          current.time > previous.time + 0.01,
          'Other category satellites continue moving',
        )
      assert.ok(
        Math.abs(current.time - after.gpu[current.marker]) < 0.002,
        'DOM clock and glass-refraction marker clock stay synchronized',
      )
    }
    after.gpu.forEach((value, index) => {
      if (index === target.marker)
        assert.ok(
          Math.abs(value - before.gpu[index]) < 0.002,
          'The refracted copy of the held marker also pauses',
        )
      else
        assert.ok(
          value > before.gpu[index] + 0.01,
          'Unrelated 3D markers keep orbiting',
        )
    })
  }
  assert.equal(
    await b.evaluate(
      `document.querySelector('.orbit-preview-stage').dataset.material`,
    ),
    'glass',
  )
  await b.evaluate(`window.previewCanvas=document.querySelector('canvas');true`)
  await b.click('.orbit-preview-materials button:nth-child(2)')
  const before = await time()
  await pause(450)
  assert.ok((await time()) > before)
  await b.click('.orbit-preview-controls button:first-child')
  await pause(200)
  const stopped = await time()
  await pause(250)
  assert.equal(await time(), stopped)
  await b.evaluate('window.captureOrbit=true')
  async function capture(ignore = false) {
    const frames = await b.evaluate(
      `window.captureOrbit=true;window.ignoreOrbitalDepth=${ignore};captureFrames`,
    )
    await b.click('.orbit-preview-controls button:nth-child(2)')
    await b.wait(`captureFrames>${frames}`)
  }
  await capture()
  await b.evaluate('window.occludedPixels=orbitPixels.slice();true')
  await capture(true)
  const revealed = await b.evaluate(
    `(()=>{const c=document.querySelector('.orbit-preview-stage canvas'),size=c.width;let count=0;for(let y=0;y<size;y++)for(let x=0;x<size;x++){if(Math.hypot(x-size/2,y-size/2)>size*.23)continue;const offset=(y*size+x)*4;let difference=0;for(let k=0;k<3;k++)difference+=Math.abs(orbitPixels[offset+k]-occludedPixels[offset+k]);if(difference>18)count++}return count})()`,
  )
  assert.ok(
    revealed > 30,
    'Rear geometry becomes visible over the planet only when depth testing is disabled',
  )
  await capture(false)
  const restored = await b.evaluate(
    'orbitPixels.reduce((sum,value,i)=>sum+Math.abs(value-occludedPixels[i]),0)',
  )
  assert.equal(
    restored,
    0,
    'Enabling depth testing restores the same occluded frame',
  )
  console.log(
    'PASS actual shared-depth occlusion:',
    revealed,
    'rear pixels blocked inside the sphere silhouette',
  )
  await b.evaluate('window.captureOrbit=false')
  await fs.mkdir('.next/orbit-preview', { recursive: true })
  async function screenshot(name) {
    const shot = await b.send('Page.captureScreenshot', { format: 'png' })
    await fs.writeFile(
      '.next/orbit-preview/' + name + '.png',
      Buffer.from(shot.data, 'base64'),
    )
  }
  await screenshot('desktop')
  await b.click('.orbit-preview-materials button:first-child')
  await capture()
  assert.equal(
    await b.evaluate(
      `previewCanvas===document.querySelector('canvas')&&document.querySelector('.orbit-preview-materials button:first-child').getAttribute('aria-pressed')==='true'`,
    ),
    true,
  )
  assert.equal(
    await time(),
    stopped,
    'Material switching preserves the paused scene',
  )
  const alpha = await b.evaluate(
    `(()=>{const size=document.querySelector('canvas').width;let min=255;for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(Math.hypot(x-size/2,y-size/2)<size*.23)min=Math.min(min,orbitPixels[(y*size+x)*4+3]);return min})()`,
  )
  assert.equal(
    alpha,
    255,
    'Glass is an opaque ray-composited optical surface, not reduced alpha',
  )
  await b.evaluate(
    `window.glassOverrides={uGlassIor:1,uGlassReflection:0,uGlassAbsorption:0}`,
  )
  await capture()
  await b.evaluate('window.identityGlass=orbitPixels.slice();true')
  await b.evaluate(`glassOverrides.uGlassIor=1.5`)
  await capture()
  await b.evaluate('window.transmittedGlass=orbitPixels.slice();true')
  const shifted = await b.evaluate(
    `(()=>{const size=document.querySelector('canvas').width;let count=0;for(let y=0;y<size;y++)for(let x=0;x<size;x++){if(Math.hypot(x-size/2,y-size/2)>size*.23)continue;const i=(y*size+x)*4;const a=identityGlass[i]+identityGlass[i+1]+identityGlass[i+2],c=orbitPixels[i]+orbitPixels[i+1]+orbitPixels[i+2];if((a<680&&c>710)||(c<680&&a>710))count++}return count})()`,
  )
  assert.ok(
    shifted > 20,
    'Changing IOR moves rear geometry, even with reflection and absorption disabled',
  )
  await b.evaluate('glassOverrides.uGlassReflection=1')
  await capture()
  const reflection = await b.evaluate(
    `(()=>{const size=document.querySelector('canvas').width;let inner=0,outer=0,ni=0,no=0;for(let y=0;y<size;y++)for(let x=0;x<size;x++){const r=Math.hypot(x-size/2,y-size/2)/size;if(r>=.26||(r>.08&&r<.24))continue;const i=(y*size+x)*4;let d=0;for(let k=0;k<3;k++)d+=Math.abs(orbitPixels[i+k]-transmittedGlass[i+k]);if(r<=.08){inner+=d;ni++}else{outer+=d;no++}}return {inner:inner/ni,outer:outer/no}})()`,
  )
  assert.ok(
    reflection.outer > reflection.inner,
    'Fresnel reflections contribute more near the silhouette',
  )
  await b.evaluate('window.glassOverrides=null')
  await capture()
  await screenshot('glass')
  await b.evaluate('window.captureOrbit=false')
  console.log(
    'PASS solid glass: opaque interior,',
    shifted,
    'refracted rear pixels, edge-weighted Fresnel, paused same-canvas material switching',
  )
  await b.evaluate(`document.querySelector('.orbit-preview-stage').focus()`)
  await b.press('ArrowRight')
  await pause(450)
  assert.equal(
    await time(),
    stopped,
    'Changing view while paused does not advance orbital time',
  )
  const point = await b.evaluate(
    `(()=>{const r=document.querySelector('.orbit-preview-stage').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`,
  )
  await b.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    ...point,
    button: 'left',
    clickCount: 1,
  })
  await b.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: point.x + 90,
    y: point.y + 45,
    button: 'left',
    buttons: 1,
  })
  await b.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x + 90,
    y: point.y + 45,
    button: 'left',
    clickCount: 1,
  })
  await pause(600)
  assert.equal(
    await b.evaluate(
      `document.querySelector('.orbit-preview-stage').hasAttribute('data-dragging')`,
    ),
    false,
  )
  await screenshot('tilted')
  await b.click('.orbit-preview-controls button:first-child')
  await pause(200)
  assert.ok((await time()) > stopped)
  await b.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: 10,
    y: 110,
  })
  await b.click('.orbit-preview-controls button:nth-child(2)')
  await pause(400)
  let target = await visibleSatellite()
  assert.ok(
    target,
    'At least one front-facing category is available to interact with',
  )
  await b.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: target.x,
    y: target.y,
  })
  await pause(120)
  assert.equal(
    await b.evaluate(
      `document.querySelector('.orbit-preview-satellite[data-category=${JSON.stringify(target.id)}]').matches(':hover')`,
    ),
    true,
  )
  const hoverBefore = await satelliteClocks()
  await pause(350)
  const hoverAfter = await satelliteClocks()
  assertContinuousHover(hoverBefore, hoverAfter, target)
  assert.equal(
    await b.evaluate(
      `document.querySelector('.orbit-preview-satellite[data-category=${JSON.stringify(target.id)}]').matches(':hover')`,
    ),
    true,
    'The moving satellite remains under the pointer during the hover check',
  )
  await b.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: 10,
    y: 110,
  })
  await pause(300)
  assert.ok(
    (await satelliteClocks()).links.find((item) => item.id === target.id).time >
      hoverAfter.links.find((item) => item.id === target.id).time + 0.01,
    'Leaving the link keeps its independent clock running',
  )
  await b.evaluate(`document.querySelector('.orbit-preview-stage').focus()`)
  await b.press('Tab')
  await b.wait(`document.activeElement.matches('.orbit-preview-satellite')`)
  target = await b.evaluate(
    `({id:document.activeElement.dataset.category,marker:Number(document.activeElement.dataset.markerIndex)})`,
  )
  await pause(100)
  const focusBefore = await satelliteClocks()
  await pause(350)
  const focusAfter = await satelliteClocks()
  assertIndependentPause(focusBefore, focusAfter, target)
  await b.evaluate('document.activeElement.blur()')
  await pause(300)
  assert.ok(
    (await satelliteClocks()).links.find((item) => item.id === target.id).time >
      focusAfter.links.find((item) => item.id === target.id).time + 0.01,
    'Blur resumes the keyboard-focused satellite',
  )
  target = await visibleSatellite()
  assert.ok(target)
  await b.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: target.x,
    y: target.y,
  })
  await b.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: target.x,
    y: target.y,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  })
  await pause(100)
  const pressBefore = await satelliteClocks()
  await pause(350)
  const pressAfter = await satelliteClocks()
  assertIndependentPause(pressBefore, pressAfter, target)
  await b.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: 10,
    y: 110,
    button: 'left',
    clickCount: 1,
  })
  await b.evaluate('document.activeElement.blur()')
  await pause(300)
  assert.ok(
    (await satelliteClocks()).links.find((item) => item.id === target.id).time >
      pressAfter.links.find((item) => item.id === target.id).time + 0.01,
    'Release outside the link and blur resume its orbit without navigating',
  )
  console.log(
    'PASS six CMS category links: stable IDs/names/destinations, continuous hover movement, individual keyboard/press pause and synchronized refracted markers',
  )
  await b.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  await pause(100)
  const still = await time()
  await pause(300)
  assert.equal(await time(), still)
  await b.send('Emulation.setEmulatedMedia', { features: [] })
  await b.viewport(390, 844)
  await b.goto(new URL('/', base).href)
  await b.wait(
    `!document.querySelector('.orb-experience')?.hasAttribute('data-entrance')&&!!document.querySelector('.orb-beta-link')`,
  )
  beta = await betaEntrance()
  assert.ok(
    beta.left >= 0 &&
      beta.right <= 390 &&
      beta.top >= 0 &&
      beta.bottom <= 844 &&
      beta.diameter >= 44 &&
      beta.upperRight &&
      !beta.overlap &&
      !beta.blocked,
    'The beta sphere remains separate, reachable and clear of mobile category buttons',
  )
  await b.click('.orb-beta-link')
  await ready()
  assert.equal(await b.evaluate('location.pathname'), '/beta')
  assert.equal(
    await b.evaluate('document.documentElement.scrollWidth<=innerWidth'),
    true,
  )
  await b.click('.orbit-preview-controls button:first-child')
  await b.wait(
    `document.querySelector('.orbit-preview-stage').dataset.renderState==='paused'`,
  )
  const mobileLinks = await b.evaluate(
    `[...document.querySelectorAll('.orbit-preview-satellite')].filter(node=>node.dataset.occluded==='false'&&getComputedStyle(node).visibility!=='hidden').map(node=>{const r=node.getBoundingClientRect(),style=getComputedStyle(node);return {id:node.dataset.category,x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,font:parseFloat(style.fontSize)}})`,
  )
  assert.ok(
    mobileLinks.length > 0,
    'Mobile exposes accessible front-facing category links',
  )
  assert.ok(
    mobileLinks.every(
      (item) =>
        item.x >= 0 &&
        item.right <= 390 &&
        item.y >= 0 &&
        item.bottom <= 844 &&
        item.width > 0 &&
        item.height >= 24 &&
        item.font >= 12,
    ),
    'Visible mobile labels remain readable and inside the viewport',
  )
  await screenshot('mobile')
  target = await visibleSatellite()
  assert.ok(target)
  await b.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: target.x,
    y: target.y,
  })
  await b.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: target.x,
    y: target.y,
    button: 'left',
    clickCount: 1,
  })
  assert.equal(
    await b.evaluate(
      `document.querySelector('.orbit-preview-stage').hasAttribute('data-dragging')`,
    ),
    false,
    'Pressing a category link does not start stage dragging',
  )
  await b.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: target.x,
    y: target.y,
    button: 'left',
    clickCount: 1,
  })
  await b.wait(
    `location.pathname==='/'&&new URLSearchParams(location.search).get('category')===${JSON.stringify(target.id)}&&document.querySelector('.orb-experience')?.dataset.category===${JSON.stringify(target.id)}`,
  )
  await b.goto(url)
  await ready()
  await b.click('.orbit-preview-controls button:first-child')
  await b.wait(
    `document.querySelector('.orbit-preview-stage').dataset.renderState==='paused'`,
  )
  target = await visibleSatellite()
  assert.ok(target)
  await b.evaluate(
    `document.querySelector('.orbit-preview-satellite[data-category=${JSON.stringify(target.id)}]').focus()`,
  )
  await b.press('Enter')
  await b.wait(
    `location.pathname==='/'&&new URLSearchParams(location.search).get('category')===${JSON.stringify(target.id)}&&document.querySelector('.orb-experience')?.dataset.category===${JSON.stringify(target.id)}`,
  )
  console.log(
    'PASS mobile category labels and real mouse/Enter navigation; stage drag does not intercept links',
  )
  await b.goto(url)
  await ready()
  await b.evaluate(
    `document.querySelector('canvas').getContext('webgl').getExtension('WEBGL_lose_context').loseContext()`,
  )
  await b.wait(
    `document.querySelector('.orbit-preview-stage').dataset.status==='fallback'`,
  )
  assert.equal(
    await b.evaluate(
      `getComputedStyle(document.querySelector('.orbit-preview-fallback')).opacity`,
    ),
    '1',
  )
  await b.send('Network.enable')
  await b.send('Network.setBlockedURLs', { urls: ['*iridescent-orb.png*'] })
  await b.goto(url)
  await b.wait(
    `document.querySelector('.orbit-preview-stage').dataset.status==='error'`,
  )
  await b.send('Network.setBlockedURLs', { urls: [] })
  await b.click('.orbit-preview-status button')
  await ready()
  assert.deepEqual(b.errors, [])
  console.log(
    'PASS orbit animation, pause/play, pointer/keyboard view, reduced motion, mobile, context-loss fallback and resource retry; no browser exceptions',
  )
  await fs.writeFile(
    '.next/orbit-preview/result.json',
    JSON.stringify(
      {
        passed: true,
        depthOccludedPixels: revealed,
        glassRefractedPixels: shifted,
        fresnel: reflection,
        categoryLinks: links.length,
        continuousHover: true,
        independentMarkerPause: true,
        mobileCategoryNavigation: true,
      },
      null,
      2,
    ),
  )
  await b.close()
  b = undefined
  const regression = spawn(
    process.execPath,
    ['scripts/verify-orb.mjs', '--stage=4', '--only'],
    {
      env: { ...process.env, PORTFOLIO_TEST_URL: base },
      windowsHide: true,
      stdio: 'inherit',
    },
  )
  assert.equal(
    await new Promise((resolve) => regression.on('exit', resolve)),
    0,
    'The main pearl Orb remains functional',
  )
} finally {
  if (b) await b.close()
  if (server) server.kill()
}
