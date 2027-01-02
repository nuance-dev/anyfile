# Sources

Nothing here comes from a person's own computer. Names, addresses and machines in the files made for the test are invented; network addresses are from the ranges kept for documentation or for home networks.

## From other projects

| File | From | Licence |
| --- | --- | --- |
| security.evtx | Velocidex evtx, testdata/Security_1_record.evtx, untouched | Apache-2.0 |
| read-violation.dmp | google/breakpad, testdata/ascii_read_av.dmp, untouched | BSD-3-Clause |
| linux-crash.dmp | rust-minidump, testdata/linux-mini.dmp, untouched | MIT |
| CALC.EXE-3FBEF7FD.pf, xp-CALC.EXE-02CD573A.pf | EricZimmerman/Prefetch, test files, untouched | MIT |
| Thumbs.db | thumbsdb crate 0.1.2, test file, untouched; its small pictures of rubber ducks came with it | WTFPL |
| dotnet.etl | microsoft/perfview, TraceEvent tests, net.4.5.x86.etl, the first seven buffers | MIT |

## Recorded by the real program, from small demos made for the test

All made by us, CC0.

| File | Recorded with |
| --- | --- |
| web.pcap | tcpdump, a page fetched from the same machine |
| web-server.cpuprofile | node --cpu-prof |
| orders.heapsnapshot | node, then most of the runtime's own objects taken out |
| report.pstats | Python cProfile |
| server.jfr | Java Flight Recorder |
| orders.pb.gz, orders-memory.pb.gz | Go runtime/pprof |
| photo-lab.callgrind, demo.massif | valgrind |
| photo-lab.perf.data, photo-lab.perf.txt | Linux perf; `_photo-lab` is the program itself, which holds the names |
| sort-a-list.strace | strace |
| viewer.core | gdb, with most of the memory taken out |
| workbench.journal | systemd-journal-remote, from invented messages, empty space taken out |

## Made for the test

Written byte by byte from each format's published description, by us, CC0.

home-network.pcapng, home-network.snoop, home-network.cap, home-network.erf, headphones.btsnoop, system.evt, 031426-9031-01.dmp, NTUSER.DAT, Registry.pol, reader.admx, reader.adml, reader.adm, Photo editor.lnk, 5d696d521de238c3.automaticDestinations-ms, $IQ7F2KD.jpg, Defragment.job, Backup photos.xml, Report.wer, webcam.inf, study-pc.nfo, thumbcache_96.db, wtmp, auth.log, firewall.syslog, dmesg.txt, audit.log, Installer.DS_Store (with the ds_store library), Photo Lab-2026-02-11.ips, Old Reader.crash, Photo Lab.sample.txt, web-server.folded, page-load.trace.json, photo-export.speedscope.json, home-scan.xml, office.nessus, shop-requests.xml, shop.hprof

pspbrwse.jbf, pspbrwse-8.jbf: Paint Shop Pro thumbnails of six drawn lighthouses, made for the test, CC0.
