# Adding a format

A family is one folder, `src/formats/<family>/`, with two files. Nothing else needs to know about it.

- `meta.ts` default-exports `Meta[]`: what each type is called, its extensions, its signature. It loads at start for everyone, so no imports but types.
- `open.ts` default-exports `Open`: bytes in, one `View` out. It loads only when needed and runs in a worker: no DOM, no network, no Node.
- `samples/<family>/`: at least one real file per type. `SOURCES.md` there says where each came from and its licence.

The contract is `src/core/types.ts`. Helpers are in `src/core/bytes.ts` (`Reader`, `Zip`, `Xml`, `inflate`, `decodeText`, `esc`).

```
node scripts/check.mjs <family>            # opens every sample with the real detector
node scripts/shot.mjs samples/<family>/x   # what people will see
npx tsc --noEmit
```

## What counts as supported

You see the content, the way its own program would show it. A list of header fields is not support. A type without a real sample does not count.

## Rules

- Wrong is worse than missing. If a part cannot be read, leave it out and say so in `facts`; never draw a guess.
- Signatures before names: files lose their extensions. Do not claim a signature that belongs to a container (`PK`, `RIFF`, `<?xml`); use `sniff` and look inside.
- Expect damaged and hostile files: check lengths before allocating, never loop on a count you have not bounded. Throwing is fine, hanging is not.
- Dependencies only through `node scripts/add.mjs <package>`, which refuses licences that do not fit MIT. Load them with a dynamic `import()` inside `open`.
- Never copy code from GPL projects. Specifications and your own reading of files are fine.
