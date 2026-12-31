# Samples of disks and discs

Real disks, and files whose licence is not stated, are in remote.json with their addresses and licences.

Every file here was made for the test. The disks themselves, the tune and the texts are free to use (CC0). The pictures on them are plates from *Kunstformen der Natur* (1899 to 1904), public domain, from Wikimedia Commons by way of `samples/web-capture`, made smaller.

## Made with the usual Linux tools

- mke2fs, tune2fs: art-forms.ext3, art-forms.ext4, jellyfish.ext2
- mkfs.cramfs: art-forms.cramfs

## Written byte by byte from the public description of each format

These did not come out of the program the format belongs to. Where remote.json holds a real file of the same type, that one is the better proof.

| Files | What they are |
| --- | --- |
| art-forms-floppy.img, art-forms-fat16.img, art-forms-fat32.img, art-forms-exfat.img | FAT12, FAT16, FAT32 and exFAT |
| art-forms.iso, jellyfish.udf | Data discs |
| art-forms-cd.cue with art-forms-cd.bin | A CD with a data track and a song |
| jellyfish.ccd with jellyfish.img, jellyfish.mds with jellyfish.mdf, jellyfish.nrg, jellyfish.cdi | The same disc as CloneCD, Alcohol 120%, Nero and DiscJuggler keep it |
| jellyfish-hfs.img, jellyfish-hfsplus.img | Classic Mac and Mac OS Extended |
| jellyfish.squashfs, .romfs, .jffs2, .ubi, .ubifs, .erofs, .simg | Flash and firmware images |
| jellyfish.qcow, .qcow2, .vhd, .vdi, .hdd, .vmdk, .sparseimage | Disks of virtual machines and Macs |
| jellyfish.E01, jellyfish.aff | Forensic copies |
| jellyfish.wim, jellyfish.esd | Windows images, with their files stored unpacked |
| two-systems-gpt.img, two-partitions-mbr.img, two-macs-apm.img, plates.lvm | Disks with several partitions |

The empty end of the FAT16, FAT32, exFAT and ext3 disks is cut off to keep them small.
