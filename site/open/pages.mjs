// The pages for people who are stuck with one kind of file. A page is only here if its sample is ours to show and the type was tried on more files than our own.
export default [
  { slug: 'publisher', ext: '.pub', name: 'Microsoft Publisher', from: 'samples/publishing/brochure.pub', file: 'Brochure.pub', alt: 'A folded gallery brochure made in Publisher, open in Muestro with its text, colours and clip art',
    title: 'Open a .pub file without Publisher', lead: 'Muestro shows Publisher files with their pages, text, pictures and tables. It is free and works on Windows, Mac and Linux, or right here in the browser.',
    text: `<h2>Why your file stopped opening</h2>
<p>Microsoft ended Publisher in October 2026. With Microsoft 365 you can <a href="https://support.microsoft.com/en-us/publisher/microsoft-publisher-will-no-longer-be-supported-after-october-2026">no longer open or edit .pub files in it</a>. The files themselves are fine, they only need another program.</p>
<h2>What works and what doesn’t</h2>
<ul><li>Files open from every version since the first one, from 1991. We had only one or two real files each from versions 1 to 2000, so a file that old may look a little different from the original.</li><li>You can look, zoom and copy the text. You can’t edit the file.</li><li>If you don’t have a font the file uses, a similar one takes its place, so lines can break differently.</li></ul>
<h2>If you need to edit it, or it looks wrong</h2>
<p>Try LibreOffice Draw, which is free and opens .pub files for editing. Complex layouts can shift. If somebody near you still has a bought copy of Publisher, ask them to save the file as PDF too.</p>
<h2>Is it really a Publisher file?</h2>
<p>Some .pub files are keys for logging in to servers. They are a single line of text that starts with <code>ssh-</code>. Muestro tells the two apart.</p>` },
  { slug: 'winmail-dat', ext: 'winmail.dat', name: 'winmail.dat', from: 'samples/mail-people/winmail.dat', file: 'winmail.dat', alt: 'A winmail.dat file open in Muestro: the message and the five files that were attached to it',
    title: 'Open a winmail.dat file and save what is inside', lead: 'Somebody sent you files and all you got is winmail.dat. Open it here: you see the message and every attachment, and you can save each one.',
    text: `<h2>How to get your files out</h2>
<ol><li>Save winmail.dat from your mail program.</li><li>Open it with the button above.</li><li>Click an attachment, then choose “Save a copy”.</li></ol>
<h2>Why you got it</h2>
<p>Outlook sometimes packs a message in a format of its own, called Rich Text or TNEF. Gmail, Apple Mail and others then show one strange file instead of the attachments. To stop it, ask the sender to set the message format in Outlook to HTML and send it again.</p>
<h2>What works and what doesn’t</h2>
<ul><li>We tried 22 public test files. All 18 with something in them opened. The other four hold an empty message.</li><li>Meetings show as a card with time and place.</li><li>If an attachment is missing here, it was most likely never in the file. Ask the sender.</li></ul>` },
  { slug: 'pages', ext: '.pages', name: 'Apple Pages', from: 'samples/iwork/boxes-and-arrow.pages', file: 'Boxes and arrow.pages', alt: 'A Pages document with a table, text boxes and shapes, open in Muestro',
    title: 'Open a .pages file on Windows', lead: 'Muestro shows Apple Pages documents on Windows, Linux or in any browser. You need no Mac and no Apple account.',
    text: `<h2>What works and what doesn’t</h2>
<ul><li>Documents from Pages ’09 and from Pages 2013 and later open. We tried 10 public test files: nine opened, and the tenth has a password.</li><li>Text, tables, pictures, shapes, headers and footnotes are drawn. Lines and pages can break in other places than on a Mac.</li><li>You can look and copy the text. You can’t edit the document.</li></ul>
<h2>If you need to edit it</h2>
<p>Sign in at <a href="https://www.icloud.com/pages">icloud.com</a> with a free Apple account and upload the document there. Or ask the sender for a copy: in Pages, File, Export To, Word.</p>
<h2>If it has a password</h2>
<p>Muestro can’t open it. Ask the sender for a copy without one.</p>` },
  { slug: 'mpp', ext: '.mpp', name: 'Microsoft Project', from: 'samples/planning-life/home move.mpp', file: 'Home move.mpp', alt: 'A Microsoft Project plan for a house move, open in Muestro as a chart of tasks and dates',
    title: 'Open an .mpp file without Microsoft Project', lead: 'Muestro shows the plan as a chart: tasks, dates, dependencies and who does what. It is free, and the file stays on your computer.',
    text: `<h2>What works and what doesn’t</h2>
<ul><li>Plans from Project 2000 up to 2019 open in our tests. We tried 22 public test files: of the 16 that hold tasks, all but one from before Project 2000 opened.</li><li>You see the tasks as a chart, and as a table with the button at the bottom.</li><li>A plan with no tasks in it, only people or calendars, doesn’t open.</li><li>You can’t change the plan. It shows the tasks, not the costs or resource sheets.</li></ul>
<h2>If you need to edit it</h2>
<p>ProjectLibre is free and opens .mpp files for editing. Or ask the sender for a PDF or an Excel export if you only need the dates.</p>` },
  { slug: 'msg', ext: '.msg', name: 'Outlook message', from: 'samples/mail-people/Trip plan.msg', file: 'Trip plan.msg', alt: 'An Outlook message with a table, a picture and an attachment, open in Muestro',
    title: 'Open an Outlook .msg file on Mac or Windows', lead: 'Muestro shows a saved Outlook message as it was sent, with its pictures and attachments. You don’t need Outlook or an account.',
    text: `<h2>What works and what doesn’t</h2>
<ul><li>We tried 53 public test files. 52 opened, as messages, meetings, contacts, tasks or notes. The last one is empty.</li><li>Click an attachment to look at it, then choose “Save a copy” to keep it.</li><li>Pictures that a message would load from the internet stay out, so the sender can’t see that you opened it.</li><li>You can’t reply from here.</li></ul>
<h2>A whole mailbox</h2>
<p>Muestro also opens .pst and .ost files from Outlook, .mbox files and .eml messages.</p>` },
  { slug: 'eagle', ext: '.brd', name: 'Eagle', from: 'samples/boards-kicad/usb-c-breakout.brd', file: 'USB-C breakout.brd', alt: 'A small USB-C circuit board drawn in Eagle, open in Muestro from both sides',
    title: 'Open Eagle .brd and .sch files without Eagle', lead: 'Muestro draws Eagle boards from both sides, layer by layer, and Eagle schematics and libraries too. Files from before version 6 also open.',
    text: `<h2>Why you may be stuck</h2>
<p>Autodesk <a href="https://www.autodesk.com/eagleannouncement">stopped selling and supporting Eagle</a> on 7 June 2026. Files from before version 6, which came out in 2011, are harder still: they are in a format of their own that <a href="https://dev-docs.kicad.org/en/import-formats/eagle/index.html">KiCad doesn’t read</a>.</p>
<h2>What works and what doesn’t</h2>
<ul><li>We tried 60 files from 60 public projects, version 6 to 9. 57 opened, and the other three have nothing drawn in them.</li><li>We tried 17 older ones, version 4.14 to 5.11, among them Arduino’s own Uno, Mega and Diecimila. All opened. That works here in the browser and in the apps.</li><li>Eagle doesn’t keep poured copper in the file, only its outline, so Muestro pours it again. Don’t use the picture to make a board.</li><li>You can look, zoom and turn layers on and off. You can’t edit.</li></ul>
<h2>If you need to edit it</h2>
<p>KiCad is free and imports files from version 6 and later: File, Import, then Eagle. Autodesk’s Fusion opens Eagle files as well.</p>
<h2>Is it really an Eagle file?</h2>
<p>Other programs use the same endings. A .brd can be from Allegro or an old KiCad, and a .sch is often a KiCad schematic. Muestro looks inside to tell, and opens the KiCad ones too.</p>` },
  { slug: 'finale', ext: '.musx', name: 'Finale', from: 'samples/scores/zwei_gesange.musx', file: 'Zwei Gesänge.musx', alt: 'A Brahms song for alto, viola and piano, written in Finale and open in Muestro',
    title: 'Open a Finale .musx file without Finale', lead: 'Muestro shows the score on its pages and plays it. It is free and works on Windows, Mac and Linux, or right here in the browser.',
    text: `<h2>Why you may be stuck</h2>
<p>MakeMusic <a href="https://www.finalemusic.com/blog/end-of-finale-new-journey-dorico-letter-from-president/">ended Finale in August 2024</a> and no longer sells it. If you already have a licence, it says you can still activate Finale on a new computer.</p>
<h2>What works and what doesn’t</h2>
<ul><li>Files that end in .musx open, which is what Finale 2014 and later save. All 70 public test files we tried opened. Most are short and test one thing each, so a big score can hold something we haven’t seen.</li><li>Notes, lyrics, slurs, tuplets and dynamics are drawn again from the file. Spacing and line breaks can differ from Finale, so check before you print parts.</li><li>Older files that end in .mus don’t open.</li><li>You can look and listen. You can’t edit.</li></ul>
<h2>If you need to edit it</h2>
<p>Other notation programs, such as Dorico and MuseScore, read MusicXML. Somebody who still has Finale can export your score in that format, and can save an old .mus as .musx too. If you have Finale yourself, export everything now, while it still runs.</p>` },
  { slug: 'access', ext: '.mdb', name: 'Microsoft Access', from: 'samples/databases/access-97.mdb', file: 'Access 97.mdb', alt: 'A table from an Access 97 database open in Muestro, with the other tables along the bottom',
    title: 'Open an Access .mdb or .accdb file without Access', lead: 'Muestro shows the tables in an Access database on Windows, Mac or Linux, or right here in the browser. Files from Access 97 open too.',
    text: `<h2>Why a very old file won’t open</h2>
<p>Since Access 2013, Access <a href="https://support.microsoft.com/en-us/access/convert-a-database-to-the-accdb-file-format">can’t convert an Access 97 database directly</a>. Microsoft’s way is to open it in an older Access first and save it in a newer format. To read what is in it, you don’t need that.</p>
<h2>What works and what doesn’t</h2>
<ul><li>We tried 72 public test files, most of them from Access 97 to 2007. 65 opened, six are empty templates with nothing to show, and one is locked.</li><li>You see the tables and their rows. Forms, reports, queries and macros stay out.</li><li>A database with a password doesn’t open.</li><li>You can’t change the data.</li></ul>
<h2>If you need to edit it</h2>
<p>LibreOffice Base is free and can connect to Access files on Windows. For one table, it is often easier to ask the owner for an Excel or CSV export.</p>` },
  { slug: 'visio', ext: '.vsd', name: 'Microsoft Visio', from: 'samples/vector-legacy/use-cases.vsdx', file: 'Use cases.vsdx', alt: 'A Visio diagram of people and what they can do on a website, open in Muestro',
    title: 'Open a Visio .vsd or .vsdx file without Visio', lead: 'Muestro shows Visio drawings page by page on Windows, Mac or Linux, or right here in the browser. You need no Microsoft account.',
    text: `<h2>What works and what doesn’t</h2>
<ul><li>Both kinds open: the older .vsd and the .vsdx that Visio has saved since 2013. We tried 43 public test files, and all of them opened.</li><li>Every page of the drawing is there, with its shapes, text, lines and pictures. If you don’t have a font the file uses, a similar one takes its place.</li><li>You can look, zoom and copy the text. You can’t edit, and macros never run.</li></ul>
<h2>If you need to edit it</h2>
<p>LibreOffice Draw is free and opens both kinds for editing. Complex drawings can shift. If your work or school has Microsoft 365, <a href="https://support.microsoft.com/en-US/Outlook/visio-file-support">Visio for the web</a> may be part of it.</p>` },
  { slug: 'mbox', ext: '.mbox', name: 'Mailbox', from: 'samples/mail-people/hut.mbox', file: 'Hut.mbox', alt: 'A mailbox with five messages, open in Muestro with sender, date and first line of each',
    title: 'Open an .mbox file without a mail program', lead: 'Muestro lists every message in the file and opens the one you click, with its attachments. No import, no account, and your mail stays on your computer.',
    text: `<h2>Where the file comes from</h2>
<p>An .mbox file is a whole mailbox in one file. Gmail gives you one when you <a href="https://support.google.com/accounts/answer/3024190">download your data</a> with Google Takeout, and Thunderbird and Apple Mail use the format too. If Takeout gave you a .zip or .tgz, open that here and click the .mbox inside.</p>
<h2>What works and what doesn’t</h2>
<ul><li>We tried four public mailing list archives with 901 messages. Muestro found every one.</li><li>Big files open without being loaded whole. A test file of 1.1 GB with 19,740 messages took about three seconds on our computer.</li><li>Click an attachment to look at it, then choose “Save a copy” to keep it.</li><li>Pictures that a message would load from the internet stay out, so the sender can’t see that you opened it.</li><li>You can’t reply, or move messages to another mail program from here.</li></ul>
<h2>If you want the mail back in a mail program</h2>
<p>Apple Mail imports .mbox files: File, Import Mailboxes. Thunderbird is free and can import them as well.</p>
<h2>Mail from Outlook</h2>
<p>Outlook saves .pst, .ost and .msg files instead. Muestro opens those too.</p>` },
  { slug: 'statistics', ext: '.sav', name: 'SPSS, Stata and SAS', from: 'samples/statistics/penguins.sav', file: 'Penguins.sav', alt: 'An SPSS file with measurements of 344 penguins, open in Muestro as a table',
    title: 'Open SPSS .sav, Stata .dta and SAS .sas7bdat files for free', lead: 'Muestro shows the data as a table, with a list of the variables and what their codes mean. You need no licence, and the data never leaves your computer.',
    text: `<h2>What works and what doesn’t</h2>
<ul><li>SPSS .sav, .zsav and .por, Stata .dta and SAS .sas7bdat and .xpt open. We tried 78 public test files from the R and Python tools for these formats, and all of them opened.</li><li>We compared 75 of them, 387,000 cells, with <a href="https://github.com/Roche/pyreadstat">another free reader</a>. The values are the same. Where a code has a label, Muestro shows the label.</li><li>Values that SPSS was told to treat as missing are shown as they stand in the file.</li><li>Press “Variables” for the names, labels and types, and “Codes” to see the numbers behind the labels.</li><li>You can look and copy. You can’t change the data or run a test on it.</li></ul>
<h2>Private data</h2>
<p>Study data often may not be uploaded anywhere. This page reads the file on your own computer, and the app also works without a connection. <a href="https://github.com/nuance-dev/muestro/blob/main/SECURITY.md">How to check that</a>.</p>
<h2>If you need to work with it</h2>
<p>GNU PSPP is free and opens SPSS files. R with the haven package reads all three kinds, and so does Python with pyreadstat.</p>` },
];
