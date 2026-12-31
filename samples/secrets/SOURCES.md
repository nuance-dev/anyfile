# Where these files come from

Every key, password and token here was made for these tests or is a published example. None of them opens anything. People, companies and addresses are invented and use reserved names such as harbour.example.

| File | From | Licence |
|---|---|---|
| vaccination.hc1 | eu-digital-green-certificates/dgc-testdata, AT/2DCode/raw/1.json (the official test person) | Apache-2.0 |
| rfc8785.whl.sigstore | sigstore/sigstore-python, test/assets/bundle_v3_github.whl.sigstore | Apache-2.0 |
| UTC--2026...json | the test vector in the Web3 Secret Storage definition, ethereum.org | CC0 |
| everything else in this folder | made for the test | CC0 |

Made with the real program:

- OpenSSL: certificates, request, revocation list, p7b, p7m, p7s, p12, keys, dhparam, timestamp, OCSP answer, invoice.xml.enc, signing.pvk, and the signatures around the Apple profiles, passes and Boathouse lease.asice
- GnuPG: Mira Solberg.asc, friends.gpg, jonas-secret.asc, invoice.xml.asc, invoice.xml.gpg, letter.txt.gpg, notice.txt.asc, pubring.kbx, 3F9A71C2D4.key
- Java keytool (with Bouncy Castle for the Android one): server.jks, app.jceks, android.bks
- age: key.agekey, invoice.xml.age, invoice-armored.age
- pykeepass: Passwords.kdbx. SQLite, with the tables of Bitcoin Core: wallet.dat

Made for the test, byte by byte or as text, from the published description of each format: the SSH files, mira.ppk, minisign and signify files, hs_ed25519_public_key, krb5.keytab, krb5cc_1000.ccache, home.luks (header only), Old passwords.kdb, login.keychain-db (its records are empty), tidegauge.cat, sensor.der, Almanac.snk, production.vault, the web tokens and keys, vaccinations.smart-health-card, the credential, the attestation, the password exports, the one-time codes, the connections and saved logins, the wallet passes and their pictures.

remote.json lists files written by other programs. They are fetched for tests only.
