# Is it safe?

**It sends nothing.** Muestro has no account, no tracking, no update check and no code that talks to a server. The policy in [tauri.conf.json](src-tauri/tauri.conf.json) (`connect-src`) blocks the window from reaching anything but itself. Two things can go online, and both start with your click: a link opens in your browser, and a web page that wants the internet gets it when you press Online.

**Check it.** Turn the network off: everything still opens. On a Mac, Little Snitch or LuLu shows every connection an app makes. On Windows, the WebView2 engine is Microsoft's and may contact Microsoft on its own.

**A bad file stays in a box.** Files are taken apart by JavaScript and WebAssembly inside the browser engine of your system. The native part of the app ([three files](src-tauri/src)) only hands over the bytes. Programs for your computer, scripts and macros are shown, never run. Old games, chip music and models written as code run in a small machine inside the window that can reach nothing else. A web page runs in a frame that cannot reach the app or your other files.

**It changes a file only when you save.** The new version is written beside the old one first, then put in its place.

**Check the download.** From 1.3.1 the Windows and Linux files carry GitHub's proof that they were built from this code, in the open:

```
gh attestation verify Muestro-windows.exe --repo nuance-dev/muestro
```

The Mac app is signed and checked by Apple. `checksums.txt` is part of every release.

**Or install nothing.** The [browser version](https://nuance-dev.github.io/muestro/) is the same code.

Found a hole? [Tell us in private](https://github.com/nuance-dev/muestro/security/advisories/new).
