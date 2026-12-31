@* Counting lines. This small program counts the lines of its input.
It is a book first and a program second.

@c
@<Header files@>@;

int main(void)
{
  int c;
  long lines = 0;
  @<Read everything and count@>;
  printf("%ld lines\n", lines);
  return 0;
}

@ We need only one library.

@<Header files@>=
#include <stdio.h>

@ A line ends with |'\n'|. If the last one does not, we count it all the same,
because a reader would.

@<Read everything and count@>=
{
  int last = '\n';
  while ((c = getchar()) != EOF) {
    if (c == '\n') lines++;
    last = c;
  }
  if (last != '\n') lines++;
}

@* Index.
