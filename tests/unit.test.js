// Run with: node --test tests/unit.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const { buildItems, parseProcesses, parseQuery, shellQuote } = require('../restart-app.js')

function app(pid, name, path, more) {
  return Object.assign({ pid, name, path, names: [name, path.split('/').pop().replace(/\.app$/, '')], inDock: true, inFront: false }, more)
}

const chrome = app(100, 'Google Chrome', '/Applications/Google Chrome.app')
const canary = app(110, 'Google Chrome Canary', '/Applications/Google Chrome Canary.app')
const helper = app(101, 'Google Chrome Helper', '/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper.app', { inDock: false })
const code = app(200, 'Code', '/Applications/Visual Studio Code.app', { inFront: true })
const menuBar = app(300, 'WattBar', '/Applications/WattBar.app', { inDock: false })
const notes = app(400, 'Notes', '/System/Applications/Notes.app')
const agent = app(500, 'Control Center', '/System/Library/CoreServices/ControlCenter.app', { inDock: false })
const apps = [helper, chrome, canary, code, menuBar, notes, agent]

function items(query, more) {
  return buildItems(Object.assign({ query, apps, processes: [], commandOf: () => '' }, more))
}
const titles = (query, more) => items(query, more).map((item) => item.title)

test('an exact name comes before longer names that contain it', () => {
  assert.deepEqual(titles('google chrome'), ['Google Chrome', 'Google Chrome Canary'])
  assert.deepEqual(titles('canary'), ['Google Chrome Canary'])
})

test('helpers and macOS agents are left out, menu bar apps and Notes are not', () => {
  assert.deepEqual(titles('helper'), ['No running app matches “helper”'])
  assert.deepEqual(titles('control'), ['No running app matches “control”'])
  assert.deepEqual(titles('watt'), ['WattBar'])
  assert.deepEqual(titles('notes'), ['Notes'])
})

test('an app is found by its file name as well', () => {
  assert.deepEqual(titles('visual studio'), ['Code'])
})

test('special characters in the query are plain text', () => {
  const plus = app(600, 'Notepad++ (beta)', '/Applications/Notepad++ (beta).app')
  assert.deepEqual(titles('++ (', { apps: [plus, chrome] }), ['Notepad++ (beta)'])
  assert.equal(items('"; rm -rf ~; "')[0].valid, false)
})

test('å matches however macOS stores it', () => {
  const swedish = app(700, 'Pa\u030Aminnelser', '/Applications/Pa\u030Aminnelser.app')
  assert.equal(items('p\u00E5m', { apps: [swedish] }).length, 1)
  assert.equal(items('p\u00E5m', { apps: [swedish] })[0].valid, undefined)
})

test('with no query the app in front is first, and ↩ only fills in the name', () => {
  const all = items('')
  assert.equal(all[0].title, 'Code')
  assert.ok(all.every((item) => item.valid === false && !item.arg && !item.mods && !item.uid))
  assert.equal(all[0].autocomplete, 'Code')
})

test('only the ⌥ choice asks for force', () => {
  const [item] = items('watt')
  assert.equal(JSON.parse(item.arg).force, false)
  assert.equal(JSON.parse(item.mods.alt.arg).force, true)
  assert.match(item.mods.alt.subtitle, /unsaved work is lost/)
})

test('two copies of one app can be told apart', () => {
  const second = app(120, 'Google Chrome', chrome.path)
  const both = items('google chrome', { apps: [chrome, second] })
  assert.notEqual(both[0].uid, both[1].uid)
  assert.deepEqual(both.map((item) => JSON.parse(item.arg).pid), [100, 120])
})

test('CPU counts the helpers of the app, and of no other app', () => {
  const processes = parseProcesses(
    '  100   1.5 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome\n' +
    '  101  10,0 /Applications/Google Chrome.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper\r' +
    '  110  50.0 /Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary\nnonsense')
  const [first] = items('google chrome', { processes })
  assert.match(first.subtitle, /^11\.5% CPU, /)
  const second = app(120, 'Google Chrome', chrome.path)
  const both = items('google chrome', { processes, apps: [chrome, second] })
  assert.match(both[0].subtitle, /^1\.5% CPU, /)
  assert.match(both[1].subtitle, /^0\.0% CPU, /)
})

test('name:argument keeps only apps started with that argument', () => {
  const commandOf = (pid) => (pid === 110 ? '/x/Google Chrome Canary --profile-directory=Work' : '/x/Google Chrome profile')
  assert.deepEqual(titles('chrome:PROFILE', { commandOf }), ['Google Chrome Canary --profile-directory=Work'])
  assert.deepEqual(parseQuery('a:b:c'), { name: 'a', argument: 'b:c' })
})

test('paths are safe to hand to the shell', () => {
  const { execFileSync } = require('node:child_process')
  const path = "/Applications/It's \"$(echo bad)\" `x` \\.app"
  assert.equal(execFileSync('/bin/sh', ['-c', 'printf %s ' + shellQuote(path)]).toString(), path)
})
