`META.json` is an original, hand-written CPAN Meta Spec 2 fixture for a fictional
Perl distribution. The fixture is released under the repository's MIT licence.
The distribution, modules and contact are illustrative. No Perl source or
third-party distribution metadata is included.

[CPAN::Meta::Spec](https://metacpan.org/pod/CPAN::Meta::Spec) describes the
fields and version ranges. To validate from the repository root with Perl:

```sh
perl -MCPAN::Meta -e 'CPAN::Meta->load_file(shift, {lazy_validation => 0})' samples/cpan-meta/META.json
```
