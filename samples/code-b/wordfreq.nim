import std/[tables, strutils, os, algorithm]

type WordCount = tuple[word: string, count: int]

proc countWords(text: string): CountTable[string] =
  for word in text.toLowerAscii.split(Whitespace + {'.', ',', ';', '!', '?'}):
    if word.len > 0:
      result.inc(word)

iterator top(counts: CountTable[string], n: int): WordCount =
  var sorted = counts
  sorted.sort(SortOrder.Descending)
  var i = 0
  for word, count in sorted:
    if i >= n: break
    yield (word, count)
    inc i

when isMainModule:
  if paramCount() < 1:
    quit "usage: wordfreq <file>"
  let counts = countWords(readFile(paramStr(1)))
  for (word, count) in counts.top(10):
    echo align($count, 6), "  ", word
