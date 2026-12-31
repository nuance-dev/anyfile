#!/bin/sed -Ef
# Tidies plain text: quotes, dashes, spaces and empty lines

s/\r$//                      # line ends from Windows
s/[[:blank:]]+$//            # spaces nobody sees
s/(^|[[:space:](])"/\1“/g    # opening quotes
s/"/”/g                      # the others close
s/\.\.\./…/g
s/([0-9])-([0-9])/\1–\2/g    # ranges of numbers

# several empty lines become one
/^$/{
    N
    /^\n$/D
}
