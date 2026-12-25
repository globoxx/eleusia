const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')
const { JSDOM } = require('jsdom')

// Run only the small inline fallback. Neither React nor a server is required.
function startup(t) {
  const dom = new JSDOM(readFileSync(join(__dirname, '..', 'index.html'), 'utf8'))
  t.after(() => dom.window.close())
  const { document } = dom.window
  const reload = t.mock.fn()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const script = document.querySelector('body script:not([src])')
  runInNewContext(script.textContent, { document, setTimeout, location: { reload } })
  return { document, reload, root: document.getElementById('root') }
}

test('Sans démarrage, le logo apparaît à 500 ms et Réessayer remplace le chargement à 5 s', t => {
  const { document, reload } = startup(t)
  const view = document.getElementById('startup')
  const button = view.querySelector('button')
  t.mock.timers.tick(499)
  assert.ok(view.hidden)
  t.mock.timers.tick(1)
  assert.ok(!view.hidden)
  assert.ok(view.querySelector('[role="status"]'))
  t.mock.timers.tick(4499)
  assert.ok(button.hidden)
  t.mock.timers.tick(1)
  assert.equal(view.querySelector('[role="status"]'), null)
  assert.ok(!button.hidden)
  assert.equal(button.textContent.trim(), 'Réessayer')
  t.mock.timers.tick(60000)
  assert.equal(reload.mock.callCount(), 0)
  button.click()
  assert.equal(reload.mock.callCount(), 1)
})

for (const delay of [100, 1200, 6000]) {
  test(`Un démarrage à ${delay} ms retire définitivement l’écran d’attente`, t => {
    const { document, root, reload } = startup(t)
    t.mock.timers.tick(delay)
    root.textContent = 'Accueil'
    t.mock.timers.tick(10000)
    assert.equal(document.getElementById('startup'), null)
    assert.equal(root.textContent, 'Accueil')
    assert.equal(reload.mock.callCount(), 0)
  })
}
