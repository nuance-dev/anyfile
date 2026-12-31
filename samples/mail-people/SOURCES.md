# Where these files come from

| File | From | Licence |
|---|---|---|
| contacts and calendar.pst | java-libpst, src/test/resources/dist-list.pst | Apache-2.0 |
| winmail.dat | Apache POI, test-data/hmef/quick-winmail.dat | Apache-2.0 |
| dock.eml, tides.mbox | Original synthetic mail for multipart regression tests, including a generated four-pixel-wide teal PNG and invented attachment bytes. No correspondence or artwork was imported. | CC0 |
| print-shifts.ics, print-shop.vcf | Original synthetic shift calendar and contact, hand-written from RFC 5545, RFC 6350 and RFC 6868 | CC0 |
| everything else in this folder | made for the test, from the published layout of each format | CC0 |

People, addresses and pictures in the files made for the test are invented. Except for dock.eml and tides.mbox, the mailboxes, letters, databases and property lists were written with the standard library of Python (email, mailbox, sqlite3, plistlib, zipfile). Trip plan.msg, Weekly report.oft and Inbox.dbx were written byte by byte from the descriptions of the formats.

Some chat exports (Skype, Discord, Messenger, Hangouts, Google Chat, Element, KakaoTalk, LINE, Zoom, Adium, Pidgin, MSN) follow the shape those programs write, but were not written by the programs themselves.

remote.json lists more files written by real programs. They are fetched for tests only.

Names, folders and addresses of the people who saved these files were blanked in these copies.
