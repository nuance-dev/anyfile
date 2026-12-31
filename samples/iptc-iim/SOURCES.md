# IPTC photo records

Both files, including their captions and illustrations, were made for Muestro and
are released under the repository's MIT licence. The thumbnails were drawn from
geometric shapes, gradients and seeded grain, then encoded with jpeg-js as JFIF.
No photographs, camera metadata or external assets were used.

- `headland.iptc` is a standalone application record with an ASCII caption,
  three keywords and a 352 × 198 preview using a two-byte length.
- `moonlit-lake.iim` includes the envelope, UTF-8 designation, French caption,
  544 × 306 preview with a four-byte extended length and empty object data.

Layout follows [IPTC IIM 4.2](https://iptc.org/std/IIM/4.2/specification/IIMV4.2.pdf),
chapters 4–6 and 11–13, and Appendix A. The JPEG is data set 2:202, with
format 11 and version 1 in 2:200 and 2:201.
