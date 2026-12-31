/// The ten most common words of a text.
module wordfrequency;

import std.algorithm, std.array, std.range, std.stdio, std.string, std.uni;

auto mostCommon(R)(R words, size_t n)
{
    size_t[string] count;
    foreach (w; words)
        ++count[w];
    return count.byKeyValue
        .array
        .sort!((a, b) => a.value > b.value)
        .take(n);
}

unittest
{
    auto top = ["a", "b", "a"].mostCommon(1);
    assert(top.front.key == "a" && top.front.value == 2);
}

void main(string[] args)
{
    import std.file : readText;

    immutable text = args.length > 1 ? args[1].readText : "to be or not to be";
    foreach (pair; text.toLower.splitter!(c => !c.isAlpha).filter!(w => w.length > 1).mostCommon(10))
        writefln("%6d  %s", pair.value, pair.key);
}
