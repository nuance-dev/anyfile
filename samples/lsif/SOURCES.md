`shapes.lsif` is an original, hand-authored [LSIF 0.6.0](https://github.com/microsoft/language-server-protocol/blob/gh-pages/_specifications/lsif/0.6.0/specification.md)
index, released under the repository's MIT license. It describes two fictional
TypeScript files. The last call has no range tag. Its identifier and reference
role come from the shared result set's moniker and reference items.

`shapes.ts`

```ts
function square(side: number) {
  return side * side
}
```

`area.ts`

```ts
const area = square(3) + square(4);
```
