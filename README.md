# Restart App - Alfred Workflow

Quit and reopen any running app directly from Alfred.

## Install

Download `Restart.app.alfredworkflow` from [the latest release](https://github.com/musaAmir/restartapp/releases/latest) and open it. Workflows need Alfred's Powerpack.

> Version 1.0.0, the one you can download today, still closes apps by force, so save your work first. What is described below is in the next version. To use it now, run `./build.sh` and open the file it makes.

## Usage

1. Open Alfred and type `re` followed by a part of the app's name
2. Press ↩ to restart the app

| Type or press | What happens |
| :--- | :--- |
| `re slack` ↩ | Asks Slack to quit, then opens it again |
| `re slack` ⌥↩ | Closes Slack by force, then opens it again. Unsaved work is lost |
| `re` | Lists the apps that are open, with the one you're using first. ↩ fills in its name, ↩ again restarts it |
| `re chrome:profile` | Only finds apps started with an argument that contains "profile" |

## Your unsaved work

↩ asks the app to quit, just like ⌘Q does, so it can offer to save first. If the app is still open after about half a minute, it isn't restarted, and a notification says so. Nothing is closed by force unless you hold ⌥, which is meant for apps that are frozen.

## What is in the list

- Apps in the Dock and in the menu bar. Helper processes inside an app aren't listed, because the app starts them itself.
- The CPU figure covers the app and its helpers together.
- When names are alike, the exact match comes first and the path shows which app is which.

## Development

`restart-app.js` holds all the code and needs nothing installed. `info.plist` is the workflow itself.

```sh
node --test tests/unit.test.js   # anywhere
node --test tests/mac.test.js    # on a Mac: opens and restarts small test apps
./build.sh                       # packs the workflow into a file you can open
```

## Credit

The first version was built on the search script from [Alfred Process Killer](https://github.com/ngreenstein/alfred-process-killer) by Nathan Greenstein.
