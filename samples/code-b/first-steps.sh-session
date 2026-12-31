$ git init orrery
Initialized empty Git repository in /home/guest/orrery/.git/
$ cd orrery
$ echo "# Orrery" > README.md
$ git add README.md
$ git commit -m "Start"
[main (root-commit) 3f1c2ab] Start
 1 file changed, 1 insertion(+)
 create mode 100644 README.md
$ make
make: *** No targets specified and no makefile found.  Stop.
$ ls -l
total 4
-rw-r--r-- 1 guest guest 9 May  1 12:00 README.md
