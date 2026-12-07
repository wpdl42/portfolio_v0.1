import assert from 'node:assert/strict'
import { openTestBrowser, pause } from './helpers/browser.mjs'

const base = process.env.PORTFOLIO_TEST_URL ?? 'http://localhost:3000/'
const browser = await openTestBrowser({ skipEntrance: true })

async function dragHandle(distance, verify, touch) {
  const point = await browser.evaluate(`(() => {
    const handle = document.querySelector('.orb-sheet-handle').getBoundingClientRect()
    return { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }
  })()`)
  if (touch) {
    await browser.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [point],
    })
  } else {
    await browser.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      ...point,
    })
    await browser.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      ...point,
      button: 'left',
      clickCount: 1,
    })
  }
  try {
    if (touch)
      await browser.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: point.x, y: point.y + distance }],
      })
    else
      await browser.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: point.x,
        y: point.y + distance,
        button: 'left',
        buttons: 1,
      })
    await browser.wait(
      'document.querySelector(".orb-sheet").dataset.dragging === "true"',
    )
    await verify()
  } finally {
    if (touch)
      await browser.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      })
    else
      await browser.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: point.x,
        y: point.y + distance,
        button: 'left',
        clickCount: 1,
      })
  }
}

const panelHeight = () =>
  browser.evaluate(
    'document.querySelector(".orb-sheet").getBoundingClientRect().height',
  )

async function wheelPanel(deltaY) {
  const point = await browser.evaluate(`(() => {
    const scroll = document.querySelector('.orb-sheet-scroll').getBoundingClientRect()
    return { x: scroll.x + scroll.width / 2, y: scroll.y + scroll.height / 2 }
  })()`)
  await browser.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    ...point,
    deltaX: 0,
    deltaY,
  })
}

async function assertDraggedClosed(category, previousView) {
  const result = await browser.evaluate(`(async () => {
    const root = document.querySelector('.orb-experience')
    const panel = document.querySelector('.orb-sheet')
    const samples = []
    const started = performance.now()
    await new Promise(resolve => {
      function frame() {
        if (!root.dataset.category || performance.now() - started > 1800) return resolve()
        samples.push({ view: panel.dataset.view, height: panel.getBoundingClientRect().height })
        requestAnimationFrame(frame)
      }
      frame()
    })
    return { samples, category: root.dataset.category, inert: panel.inert, query: location.search, dragHeight: panel.style.getPropertyValue('--sheet-drag-height') }
  })()`)
  assert.equal(
    result.category,
    undefined,
    `${category}: one downward gesture must close the panel`,
  )
  assert.equal(result.inert, true)
  assert.equal(result.query, '')
  assert.equal(result.dragHeight, '')
  assert.ok(
    result.samples.every((sample) => sample.view === previousView),
    `${category}: closing must not stop at a partial state`,
  )
  assert.ok(
    result.samples.every((sample) => sample.height <= 62),
    `${category}: closing must not rebound to the full height`,
  )
  await browser.wait(`document.activeElement.id === 'category-${category}'`)
}

try {
  for (const width of [1440, 390]) {
    await browser.viewport(width, 900)
    for (const category of ['projects', 'notes', 'skills', 'journey']) {
      await browser.goto(base)
      await browser.wait(
        '!!document.querySelector("#category-' + category + '")',
      )
      await browser.click('#category-' + category)
      await browser.wait(
        'document.querySelector(".orb-experience").dataset.category === "' +
          category +
          '"',
      )
      await browser.wait(
        'document.querySelector(".orb-sheet").getAnimations().some(animation => animation.transitionProperty === "transform")',
      )
      await pause(850)
      const partial = await panelHeight()
      const expected =
        (category === 'skills' || category === 'journey'
          ? 0.67
          : width < 769
            ? 0.57
            : 0.52) * 900
      assert.ok(
        Math.abs(partial - expected) < 2,
        `${category} ${width}: partial layout is preserved`,
      )

      if (category === 'projects' && width === 1440) {
        await wheelPanel(90)
        await browser.wait(
          'document.querySelector(".orb-sheet").dataset.view === "expanded"',
        )
        await pause(850)
        await browser.evaluate(
          'document.querySelector(".orb-sheet-scroll").scrollTop = 180',
        )
        await wheelPanel(-80)
        await pause(150)
        assert.equal(
          await browser.evaluate(
            'document.querySelector(".orb-sheet").dataset.view',
          ),
          'expanded',
          'wheel-up must preserve expanded state while content can still scroll',
        )
        assert.ok(
          (await browser.evaluate(
            'document.querySelector(".orb-sheet-scroll").scrollTop',
          )) < 180,
          'wheel-up must scroll expanded content before collapsing',
        )
        await browser.evaluate(
          'document.querySelector(".orb-sheet-scroll").scrollTop = 0',
        )
        await wheelPanel(-90)
        await browser.wait(
          'document.querySelector(".orb-sheet").dataset.view === "partial"',
        )
        await pause(850)
        assert.ok(
          Math.abs((await panelHeight()) - partial) < 2,
          'wheel-up at the top collapses to the original partial height',
        )
      }

      await dragHandle(
        -110,
        async () => {
          assert.ok(
            Math.abs((await panelHeight()) - partial - 110) < 2,
            `${category} ${width}: the panel must follow the upward drag`,
          )
        },
        width < 769,
      )
      await browser.wait(
        'document.querySelector(".orb-sheet").dataset.view === "expanded"',
      )
      await pause(850)
      const expanded = await browser.evaluate(
        'innerHeight - 2 * document.querySelector(".orb-sheet").getBoundingClientRect().left',
      )
      assert.ok(
        Math.abs((await panelHeight()) - expanded) < 2,
        `${category} ${width}: expanded height preserves the background gutter`,
      )

      await dragHandle(
        110,
        async () => {
          assert.ok(
            Math.abs((await panelHeight()) - expanded + 110) < 2,
            `${category} ${width}: the expanded panel must follow the downward drag`,
          )
        },
        width < 769,
      )
      await browser.wait(
        'document.querySelector(".orb-sheet").dataset.view === "partial"',
      )
      await pause(850)
      assert.ok(
        Math.abs((await panelHeight()) - partial) < 2,
        `${category} ${width}: collapse returns to the original partial height`,
      )

      await browser.click('.orb-sheet-toggle')
      await browser.wait(
        'document.querySelector(".orb-sheet").getAnimations().some(animation => animation.transitionProperty === "height")',
      )
      await pause(850)
      await browser.click('.orb-sheet-toggle')
      await pause(850)
      assert.ok(
        Math.abs((await panelHeight()) - partial) < 2,
        `${category} ${width}: toggle expansion and collapse`,
      )

      await browser.click('.orb-sheet-toggle')
      await pause(850)
      await dragHandle(
        expanded - 60,
        async () => {
          assert.ok(
            Math.abs((await panelHeight()) - 60) < 2,
            `${category} ${width}: the expanded panel can reach the bottom`,
          )
        },
        width < 769,
      )
      await assertDraggedClosed(category, 'expanded')

      await browser.click('#category-' + category)
      await browser.wait(
        'document.querySelector(".orb-sheet").dataset.view === "partial"',
      )
      await pause(850)
      await dragHandle(
        partial - 60,
        async () => {
          assert.ok(
            Math.abs((await panelHeight()) - 60) < 2,
            `${category} ${width}: the partial panel can reach the bottom`,
          )
        },
        width < 769,
      )
      await assertDraggedClosed(category, 'partial')

      await browser.click('#category-' + category)
      await pause(850)
      await wheelPanel(90)
      await browser.wait(
        'document.querySelector(".orb-sheet").dataset.view === "expanded"',
      )
      await pause(850)
      await browser.evaluate(
        'document.querySelector(".orb-sheet-scroll").scrollTop = 0',
      )
      await wheelPanel(-90)
      await browser.wait(
        'document.querySelector(".orb-sheet").dataset.view === "partial"',
      )
      // Continued trackpad momentum must not turn a collapse into a close.
      for (let i = 0; i < 9; i++) {
        await pause(100)
        await wheelPanel(-30)
      }
      assert.equal(
        await browser.evaluate(
          'document.querySelector(".orb-experience").dataset.category',
        ),
        category,
      )
      assert.equal(
        await browser.evaluate(
          'document.querySelector(".orb-sheet").dataset.view',
        ),
        'partial',
      )
      await pause(300)
      await wheelPanel(-90)
      await browser.wait(
        '!document.querySelector(".orb-experience").dataset.category',
      )
      assert.equal(await browser.evaluate('location.search'), '')
      assert.equal(
        await browser.evaluate('document.querySelector(".orb-sheet").inert'),
        true,
      )
      await browser.wait(`document.activeElement.id === 'category-${category}'`)
      // Keep the pointer fixed: after collapsing it is above the panel, on
      // the Orb/background, where the next upward gesture must still close.
      await browser.click('#category-' + category)
      await pause(850)
      await wheelPanel(90)
      await browser.wait(
        'document.querySelector(".orb-sheet").dataset.view === "expanded"',
      )
      await pause(850)
      await browser.evaluate(
        'document.querySelector(".orb-sheet-scroll").scrollTop = 0',
      )
      const stationary = {
        type: 'mouseWheel',
        x: width / 2,
        y: 120,
        deltaX: 0,
        deltaY: -90,
      }
      await browser.send('Input.dispatchMouseEvent', stationary)
      await browser.wait(
        'document.querySelector(".orb-sheet").dataset.view === "partial"',
      )
      await pause(850)
      await browser.send('Input.dispatchMouseEvent', stationary)
      await browser.wait(
        '!document.querySelector(".orb-experience").dataset.category',
      )
      assert.equal(await browser.evaluate('location.search'), '')
      await browser.wait(`document.activeElement.id === 'category-${category}'`)
      console.log(
        `PASS panel motion: ${category} ${width}px, drag/snap/close, wheel expand/collapse/close, momentum guard, URL/focus cleanup`,
      )
    }
  }
  assert.deepEqual(browser.errors, [])
} finally {
  await browser.close()
}
