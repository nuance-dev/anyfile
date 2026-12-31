# Is it safe?

**It sends nothing.** Muestro has no account and no tracking. The policy in [tauri.conf.json](src-tauri/tauri.conf.json) (`connect-src`) blocks the window from reaching anything but itself. Three things can go online, and each starts with your click: a link opens in your browser, a web page gets the internet when you press Online, and Check for Updates asks GitHub for the newest version number.

**Check it.** Turn the network off: everything still opens. On a Mac, Little Snitch or LuLu shows every connection an app makes. On Windows, the WebView2 engine is Microsoft's and may contact Microsoft on its own.

**A bad file stays in a box.** Files are taken apart by JavaScript and WebAssembly inside the browser engine of your system. The native part of the app ([four files](src-tauri/src)) hands over the bytes and fetches updates. Programs for your computer, scripts and macros are shown, never run. Old games, chip music and models written as code run in a small machine inside the window that can reach nothing else. A web page runs in a frame that cannot reach the app or your other files. It has no internet until you press Online, and if it holds files from its folder, Muestro first says which.

**A download stays a download.** What you save out of a downloaded archive or letter keeps the warning that Windows and macOS put on it.

**It changes a file only when you save.** The new version is written beside the old one first, then put in its place.

**An update has to be ours.** The app takes a new version only if it carries our signature. The key for it is on no server. It never updates by itself; a copy older than six weeks says so, from its own date. Copies from a store are updated by the store.

**Nothing ships untested.** Every release waits until all of [this](.github/workflows/checks.yml) passes: no known hole in any part it is built from, every package signed by its registry, and a [hostile page](scripts/sealed.mjs) that tries 30 ways out of its frame. GitHub's CodeQL reads the code, and the Open Source Security Foundation [scores the project](https://scorecard.dev/viewer/?uri=github.com/nuance-dev/muestro).

**Check the download.** From 1.4.1 the Windows and Linux files carry GitHub's proof that they were built from this code, in the open:

```
gh attestation verify Muestro-windows.exe --repo nuance-dev/muestro
```

The Mac app is signed and checked by Apple. `checksums.txt` is part of every release.

**Or install nothing.** The [browser version](https://nuance-dev.github.io/muestro/) is the same code.

**Where it is weaker.** On Linux the browser engine runs without its own sandbox, as in most apps built this way. The Windows version has no paid certificate yet. No outside firm has audited the code, and most of it was written with AI.

Found a hole? [Tell us in private](https://github.com/nuance-dev/muestro/security/advisories/new).
