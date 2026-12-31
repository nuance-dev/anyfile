#!/usr/bin/env elvish
# Sorts photos into folders by month
use path
use str

var target = ~/Pictures
var counts = [&]

fn month {|file| date -r $file +%Y-%m }

for file [*[nomatch-ok].jpg *[nomatch-ok].png] {
  var m = (month $file)
  var folder = (path:join $target $m)
  mkdir -p $folder
  try {
    mv -n $file $folder
    set counts[$m] = (+ 1 (if (has-key $counts $m) { put $counts[$m] } else { put 0 }))
  } catch e {
    echo (styled "could not move "$file red) >&2
  }
}

keys $counts | order | each {|m|
  echo $m (str:join '' [(repeat $counts[$m] '#')]) $counts[$m]
}
