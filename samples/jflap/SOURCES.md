Both files are original synthetic JFLAP XML fixtures, licensed under MIT like Muestro.
They use the JFLAP 7 automaton wrapper and the state and transition fields documented in
[The JFLAP Book, Appendix B](https://www.jflap.org/jflapbook/jflapbook2006.pdf#page=200).

- `parity.jff` accepts strings over a, b and c containing an even number of c's. It uses an empty transition, parallel loops and opposite arrows.
- `brackets.jff` accepts balanced angle brackets. Each opening bracket pushes A and each closing bracket pops A. The machine can enter the final state when only the stack marker Z remains.
