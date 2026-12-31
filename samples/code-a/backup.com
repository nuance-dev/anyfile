$! Copies everything changed today to the backup disk
$ SET NOEXEC = 0
$ ON ERROR THEN GOTO FAILED
$ today = F$CVTIME("TODAY",,"WEEKDAY")
$ IF today .EQS. "Sunday" THEN EXIT
$ count = 0
$ LOOP:
$   file = F$SEARCH("DISK$USER:[PROJECTS...]*.*;0")
$   IF file .EQS. "" THEN GOTO DONE
$   IF F$CVTIME(F$FILE_ATTRIBUTES(file, "RDT")) .GES. F$CVTIME("TODAY")
$   THEN
$     COPY/LOG 'file' DISK$BACKUP:[DAILY]
$     count = count + 1
$   ENDIF
$   GOTO LOOP
$ DONE:
$ WRITE SYS$OUTPUT "''count' files copied"
$ EXIT 1
$ FAILED:
$ MAIL/SUBJECT="Backup failed" NL: SYSTEM
$ EXIT 2
