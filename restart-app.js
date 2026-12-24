#!/usr/bin/osascript -l JavaScript

// Restart App for Alfred.
//
//   osascript -l JavaScript restart-app.js list "<query>"     prints Alfred's result list
//   osascript -l JavaScript restart-app.js restart "<choice>" restarts the app that was picked
//
// An app is always asked to quit, the same way ⌘Q does, so it can offer to save
// your work. It is only closed by force when the choice says so (⌥↩ in Alfred).

// ---------------------------------------------------------------------------
// Plain functions. They don't touch macOS, so tests/unit.test.js can run them.
// ---------------------------------------------------------------------------

const FORCE_HINT = 'Force restart: closes the app at once, unsaved work is lost'

function fold(text) {
  return String(text || '').normalize('NFC').toLowerCase()
}

// "chrome:profile" means apps matching "chrome" that were started with an
// argument containing "profile".
function parseQuery(raw) {
  const text = String(raw || '')
  const colon = text.indexOf(':')
  if (colon === -1) return { name: fold(text).trim(), argument: '' }
  return { name: fold(text.slice(0, colon)).trim(), argument: fold(text.slice(colon + 1)).trim() }
}

// Lower is better, -1 is no match. An app can be known by several names, such
// as "Code", "Visual Studio Code" and the name of its program file.
function rank(app, query) {
  if (query === '') return 0
  const words = query.split(/\s+/)
  let best = -1
  app.names.forEach(function (candidate) {
    const name = fold(candidate)
    if (!words.every(function (word) { return name.includes(word) })) return
    let score = 3
    if (name === query) score = 0
    else if (name.startsWith(query)) score = 1
    else if (name.split(/[\s\-_.]+/).some(function (part) { return part.startsWith(words[0]) })) score = 2
    if (best === -1 || score < best) best = score
  })
  return best
}

// Helper apps live inside another app. They are started by that app, so
// restarting one on its own does nothing useful.
function isHelper(path) {
  return /\.app\//.test(path)
}

// Regular apps are the ones in the Dock. Menu bar apps count too, but not
// macOS's own background agents.
function isRestartable(app) {
  if (!/\.app$/.test(app.path) || isHelper(app.path)) return false
  return app.inDock || !/^\/(System|usr|sbin|bin)\//.test(app.path)
}

// Lines look like "  123  12.3 /Applications/Name.app/Contents/MacOS/Name".
function parseProcesses(text) {
  return String(text || '').split(/[\r\n]+/).reduce(function (found, line) {
    const match = line.match(/^\s*(\d+)\s+(\d+(?:[.,]\d+)?)\s+(.+)$/)
    if (match) found.push({ pid: Number(match[1]), cpu: Number(match[2].replace(',', '.')), path: match[3] })
    return found
  }, [])
}

// An app's work is often done by helpers inside it, so count them as well.
// With two copies of one app running, the helpers can't be told apart.
function cpuFor(app, processes, copies) {
  const inside = app.path + '/'
  return processes.reduce(function (sum, item) {
    const counts = copies > 1 ? item.pid === app.pid : item.path.startsWith(inside)
    return counts ? sum + item.cpu : sum
  }, 0)
}

function matchingArguments(command, wanted) {
  return String(command || '').split(/\s+/).filter(function (part) {
    return part.startsWith('-') && fold(part).includes(wanted)
  })
}

function choiceFor(app, force) {
  return JSON.stringify({ pid: app.pid, path: app.path, name: app.name, force: force })
}

function buildItems(options) {
  const query = parseQuery(options.query)
  const copies = {}
  options.apps.forEach(function (app) { copies[app.path] = (copies[app.path] || 0) + 1 })

  let found = options.apps
    .filter(isRestartable)
    .map(function (app) {
      const matched = query.argument ? matchingArguments(options.commandOf(app.pid), query.argument) : []
      return { app: app, rank: rank(app, query.name), matched: matched }
    })
    .filter(function (entry) { return entry.rank !== -1 && (!query.argument || entry.matched.length > 0) })

  found.sort(function (a, b) {
    return a.rank - b.rank ||
      (query.name === '' ? Number(b.app.inFront) - Number(a.app.inFront) : 0) ||
      a.app.name.localeCompare(b.app.name) ||
      a.app.pid - b.app.pid
  })

  const browsing = query.name === '' && query.argument === ''
  const items = found.map(function (entry) {
    const app = entry.app
    const cpu = cpuFor(app, options.processes, copies[app.path]).toFixed(1) + '% CPU'
    const item = {
      title: [app.name].concat(entry.matched).join(' '),
      subtitle: (browsing && app.inFront ? 'In front now, ' : '') + cpu + ', ' + app.path,
      autocomplete: app.name,
      icon: { type: 'fileicon', path: app.path },
      text: { copy: app.path, largetype: app.name },
    }
    if (browsing) {
      // Nothing has been typed yet, so the first ↩ only fills in the name. That
      // keeps a stray ↩ after "re" from restarting anything.
      item.valid = false
    } else {
      item.uid = app.path + (copies[app.path] > 1 ? '#' + app.pid : '')
      item.arg = choiceFor(app, false)
      item.mods = { alt: { valid: true, arg: choiceFor(app, true), subtitle: FORCE_HINT } }
    }
    return item
  })

  if (items.length === 0) {
    items.push({
      title: 'No running app matches “' + String(options.query).trim() + '”',
      subtitle: 'Only apps that are open right now can be restarted',
      valid: false,
    })
  }
  return items
}

function shellQuote(text) {
  return "'" + String(text).replace(/'/g, "'\\''") + "'"
}

if (typeof module !== 'undefined') {
  module.exports = {
    buildItems, cpuFor, isRestartable, matchingArguments, parseProcesses, parseQuery, rank, shellQuote,
  }
}

// ---------------------------------------------------------------------------
// macOS
// ---------------------------------------------------------------------------

function shell(command) {
  const app = Application.currentApplication()
  app.includeStandardAdditions = true
  return app.doShellScript(command)
}

function textOf(value) {
  return value.isNil() ? '' : ObjC.unwrap(value)
}

function lastPart(path) {
  return path.split('/').pop()
}

function describe(app, frontPid) {
  const path = app.bundleURL.isNil() ? '' : textOf(app.bundleURL.path)
  const program = app.executableURL.isNil() ? '' : textOf(app.executableURL.path)
  const fileName = lastPart(path).replace(/\.app$/, '')
  const name = textOf(app.localizedName) || fileName
  const pid = Number(app.processIdentifier)
  return {
    pid: pid,
    path: path,
    name: name,
    names: [name, fileName, lastPart(program)].filter(Boolean),
    inDock: Number(app.activationPolicy) === 0,
    inFront: pid === frontPid,
  }
}

function list(query) {
  ObjC.import('AppKit')
  const workspace = $.NSWorkspace.sharedWorkspace
  const front = workspace.frontmostApplication
  const frontPid = front.isNil() ? -1 : Number(front.processIdentifier)
  const apps = ObjC.unwrap(workspace.runningApplications).map(function (app) { return describe(app, frontPid) })
  return JSON.stringify({
    items: buildItems({
      query: query,
      apps: apps,
      processes: parseProcesses(shell('LC_ALL=en_US.UTF-8 /bin/ps -Aww -o pid=,pcpu=,comm=')),
      commandOf: function (pid) { return shell('/bin/ps -ww -p ' + Number(pid) + ' -o command= || true') },
    }),
  })
}

function isRunning(pid) {
  return shell('/bin/ps -p ' + Number(pid) + ' -o pid= || true').trim() !== ''
}

function waitUntilClosed(pid, seconds) {
  for (let waited = 0; waited < seconds; waited += 0.25) {
    if (!isRunning(pid)) return true
    delay(0.25)
  }
  return !isRunning(pid)
}

// An app that updates itself while quitting is gone for a moment, and macOS can
// refuse to open an app it has only just closed. So try for a few seconds.
function reopen(path, bundleId, asNewCopy) {
  const flag = asNewCopy ? '-n ' : ''
  for (let attempt = 0; attempt < 10; attempt += 1) {
    delay(0.5)
    try {
      shell('/usr/bin/open ' + flag + shellQuote(path))
      return true
    } catch (error) { /* try again */ }
  }
  if (!bundleId) return false
  try {
    shell('/usr/bin/open -b ' + shellQuote(bundleId))
    return true
  } catch (error) {
    return false
  }
}

// Returns the text for the notification. Empty means that all went well.
function restart(choiceText, patience) {
  ObjC.import('AppKit')
  const choice = JSON.parse(choiceText)
  const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(choice.pid))

  // The app may have closed since the list was shown, and its number may even
  // belong to something else by now.
  if (app.isNil() || app.bundleURL.isNil() || textOf(app.bundleURL.path) !== choice.path) {
    return choice.name + ' is no longer running, so nothing was restarted.'
  }

  const bundleId = textOf(app.bundleIdentifier)
  const asked = choice.force === true ? app.forceTerminate : app.terminate
  if (!asked) return choice.name + ' could not be asked to quit. It is still open.'

  if (!waitUntilClosed(choice.pid, 3)) {
    // Most likely it is asking about unsaved work, so bring that question forward.
    app.activateWithOptions($.NSApplicationActivateIgnoringOtherApps)
    if (!waitUntilClosed(choice.pid, patience)) {
      return choice.name + ' is still open, so it was not restarted. Hold ⌥ to force it, unsaved work is then lost.'
    }
  }

  const others = ObjC.unwrap($.NSWorkspace.sharedWorkspace.runningApplications).some(function (other) {
    return !other.bundleURL.isNil() && textOf(other.bundleURL.path) === choice.path &&
      Number(other.processIdentifier) !== Number(choice.pid) && isRunning(other.processIdentifier)
  })
  return reopen(choice.path, bundleId, others) ? '' : choice.name + ' was closed but could not be opened again.'
}

function run(argv) {
  const mode = argv[0]
  if (mode === 'list') return list(argv[1] || '')
  if (mode === 'restart') return restart(argv[1], Number(argv[2] || 30))
  throw new Error('Use "list" or "restart".')
}
