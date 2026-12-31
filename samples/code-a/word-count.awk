#!/usr/bin/awk -f
# The most common words of a text, with bars.

{
    gsub(/[^[:alpha:]' ]/, " ")
    for (i = 1; i <= NF; i++) {
        word = tolower($i)
        if (length(word) > 3) {
            count[word]++
            total++
        }
    }
}

END {
    for (word in count)
        if (count[word] > top) top = count[word]

    for (n = top; n > 0 && shown < 20; n--)
        for (word in count)
            if (count[word] == n && shown++ < 20) {
                bar = sprintf("%" int(40 * n / top) "s", "")
                gsub(/ /, "#", bar)
                printf "%-14s %5d %5.1f%% %s\n", word, n, 100 * n / total, bar
            }
}
