# PSoC memory images

Both fixtures are original synthetic data released under the repository's MIT
licence. The identifiers are illustrative. The payloads contain labels and
number sequences only.

- `ramps.cyacd` contains two 128-byte rows in separate flash arrays. Each
  record ends with the two's complement of its byte sum. See Infineon's
  [Bootloader and Bootloadable v1.50, page 57](https://www.infineon.com/assets/row/public/documents/cross-divisions/396/infineon-component-bootloadable-bootloader-v1.50-software-module-datasheets-en.pdf#page=57).
- `levels.cyacd2` contains two variable-length RAM records with a gap and
  an application verification range. See the CYACD2 file format in
  [Infineon AN213924, Appendix C](https://documentation.infineon.com/psoc6/docs/hzt1667483412402).
