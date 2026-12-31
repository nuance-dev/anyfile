Both unsigned archives and their contents are original MIT-licensed examples for Muestro.
They were made with the [mar 3.2.1 utility](https://pypi.org/project/mar/3.2.1/)
following the [Mozilla MAR specification](https://source.firefox.dev/docs/toolkit/mozapps/update/docs/MarFiles.html).

- `notebook.mar` uses XZ for a complete update manifest, release notes, a Spanish translation and a JSON palette.
- `earlier.mar` uses bzip2 for the same notes and translation.

From the directory containing those four original files, the commands were

```sh
mar -J -H notebook-test -V 2.1 -c notebook.mar updatev3.manifest notes.txt locale/es.txt theme.json
mar -j -H notebook-test -V 1.0 -c earlier.mar notes.txt locale/es.txt
```
