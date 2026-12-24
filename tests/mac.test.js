// Opens small test apps and restarts them with the scripts from info.plist, run
// the way Alfred runs them. Needs a Mac with Xcode's command line tools.
//
// Run with: node --test tests/mac.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')

const root = path.join(__dirname, '..')
const workflow = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', path.join(root, 'info.plist')]))
const scriptOf = (type) => workflow.objects.find((object) => object.type === type).config.script
const folder = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'restart-app-'))
const program = path.join(folder, 'TestApp')
const made = []

function runScript(type, argument) {
  const result = spawnSync('/bin/bash', ['-c', scriptOf(type), 'bash', argument], { cwd: root, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout
}
const list = (query) => JSON.parse(runScript('alfred.workflow.input.scriptfilter', query)).items
const restart = (choice) => runScript('alfred.workflow.action.script', choice)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function makeApp(name, behaviour, menuBarOnly = false) {
  const bundle = path.join(folder, name + '.app')
  const logFile = path.join(folder, name + '.log')
  fs.mkdirSync(path.join(bundle, 'Contents/MacOS'), { recursive: true })
  fs.copyFileSync(program, path.join(bundle, 'Contents/MacOS/TestApp'))
  fs.writeFileSync(path.join(bundle, 'Contents/Info.plist'), JSON.stringify({
    CFBundleExecutable: 'TestApp', CFBundlePackageType: 'APPL', CFBundleName: name,
    CFBundleIdentifier: 'test.restartapp.' + name.replace(/[^a-z]/gi, ''),
    Behaviour: behaviour, LogFile: logFile, LSUIElement: menuBarOnly,
  }))
  execFileSync('plutil', ['-convert', 'xml1', path.join(bundle, 'Contents/Info.plist')])
  execFileSync('codesign', ['--force', '--sign', '-', bundle], { stdio: 'pipe' })
  const events = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').map((line) => line.split(' ')) : [])
  const self = {
    bundle,
    events: () => events().map(([event]) => event),
    pids: () => events().filter(([event]) => event === 'opened').map(([, pid]) => Number(pid)),
    async waitFor(count) {
      for (let i = 0; i < 80 && self.pids().length < count; i += 1) await sleep(250)
      assert.equal(self.pids().length, count, name + ' was opened: ' + JSON.stringify(events()))
      await sleep(500)
    },
    async open() {
      execFileSync('open', [bundle])
      await self.waitFor(1)
    },
  }
  made.push(self)
  return self
}

const alive = (pid) => spawnSync('ps', ['-p', String(pid)]).status === 0

test.before(() => {
  execFileSync('swiftc', ['-swift-version', '5', '-o', program, path.join(__dirname, 'fixtures/TestApp.swift')], { stdio: 'inherit' })
})
test.after(() => {
  made.flatMap((app) => app.pids()).filter(alive).forEach((pid) => process.kill(pid, 'SIGKILL'))
  fs.rmSync(folder, { recursive: true, force: true })
})

test('an app is asked to quit and then opened again', async () => {
  const app = makeApp("Zq Polite's $HOME & åäö", 'polite')
  await app.open()
  const items = list('zq polite')
  assert.equal(items.length, 1, JSON.stringify(items))
  assert.match(items[0].subtitle, /^\d+\.\d% CPU, /)
  assert.equal(restart(items[0].arg), '')
  await app.waitFor(2)
  assert.deepEqual(app.events(), ['opened', 'asked', 'closed', 'opened'])
  assert.notEqual(app.pids()[0], app.pids()[1])

  // The first choice now points at a process that is gone.
  assert.match(restart(items[0].arg), /no longer running/)
  assert.equal(app.pids().length, 2)
})

test('an app that takes time to save is waited for', async () => {
  const app = makeApp('Zq Saver', 'saves')
  await app.open()
  assert.equal(restart(list('zq saver')[0].arg), '')
  await app.waitFor(2)
  assert.deepEqual(app.events(), ['opened', 'asked', 'closed', 'opened'])
})

test('an app that refuses stays open, and only ⌥ closes it', async () => {
  const app = makeApp('Zq Refuser', 'refuses')
  await app.open()
  const [item] = list('zq refuser')
  assert.match(restart(item.arg), /is still open, so it was not restarted/)
  assert.deepEqual(app.events(), ['opened', 'asked'])
  assert.ok(alive(app.pids()[0]))

  assert.equal(restart(item.mods.alt.arg), '')
  await app.waitFor(2)
  assert.deepEqual(app.events(), ['opened', 'asked', 'opened'])
  assert.ok(!alive(app.pids()[0]))
})

test('a similar name and a menu bar app are handled separately', async () => {
  const short = makeApp('Zq Pal', 'polite', true)
  const long = makeApp('Zq Pal Beta', 'polite')
  await long.open()
  await short.open()
  const items = list('zq pal')
  assert.deepEqual(items.map((item) => item.title), ['Zq Pal', 'Zq Pal Beta'])
  assert.equal(restart(items[0].arg), '')
  await short.waitFor(2)
  assert.deepEqual(long.events(), ['opened'])
})

test('with two copies open, only the chosen one is replaced', async () => {
  const app = makeApp('Zq Twin', 'polite')
  await app.open()
  execFileSync('open', ['-n', app.bundle])
  await app.waitFor(2)
  const [first, second] = app.pids()
  const choice = list('zq twin').map((item) => JSON.parse(item.arg)).find((item) => item.pid === first)
  assert.equal(restart(JSON.stringify(choice)), '')
  await app.waitFor(3)
  assert.ok(!alive(first))
  assert.ok(alive(second))
})

test('the full list has Finder in it and restarts nothing by itself', () => {
  const items = list('')
  assert.ok(items.some((item) => item.title === 'Finder'), JSON.stringify(items.map((item) => item.title)))
  assert.ok(items.every((item) => item.valid === false && item.arg === undefined))
  assert.ok(items.every((item) => !/\.app\/.*\.app$/.test(item.icon.path)))
})
