# MINIX filesystem images

These original 32 KiB images and all their contents are released under CC0 1.0.
Each was formatted with util-linux mkfs.minix 2.41.5 using 16 requested inodes.
A small offline writer populated the inode table, allocation maps, directory
records and file data directly. No filesystem was mounted. The owner and group
numbers are zero and the timestamps are fixed. Each image passes
`fsck.minix -f -l`.

Each disk contains README.txt, an empty Draft.txt and an Observations folder
with a simulated temperature series in CSV format.

- `orchard.minix` uses V1 with 14-byte names and 15 readings.
- `harbour.minix` uses V2 with 30-byte names and 180 readings.
- `ridge.minix` uses V3 with a long filename and 950 readings across seven
  direct zones and two zones reached through a single indirect block.

The [MINIX 3 filesystem layout](https://marz.utk.edu/my-courses/cosc562/fs/minix/)
documents the on-disk structures. The samples contain no operating system code.
