`fare.c.gcov` was generated with GCC and gcov 14.2.0 from an original, synthetic
fare calculation. The source in the listing and the report are released under
the repository's MIT licence. All names are relative. The six trips exercise
both fare classes and leave the invalid-stop return untested.

To reproduce, take the text after the second colon of each positive-numbered
source row, keeping whitespace, and save it as `fare.c` in a clean directory.
Build with `gcc -O0 --coverage -o fare fare.c`, run the example once, then use
`gcov -b -c -a fare.c`. GCC reports 91.67% of 12 lines executed and 83.33%
of 12 branches taken at least once.

[Annotated listing format in the GCC manual](https://gcc.gnu.org/onlinedocs/gcc/Invoking-Gcov.html)
