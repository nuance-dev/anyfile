/* REXX: copies every changed file to a dated folder */
parse arg source target .
if target = '' then do
  say 'Usage: backup source target'
  exit 1
end

today  = date('S')
folder = target'/'left(today, 4)'-'substr(today, 5, 2)'-'right(today, 2)
copied = 0

address system 'ls -1' source with output stem file.
do i = 1 to file.0
  parse var file.i name '.' ext
  if wordpos(translate(ext), 'TMP BAK LOG') > 0 then iterate
  address system 'cp -u' source'/'file.i folder'/'
  if rc = 0 then copied = copied + 1
end

say copied 'of' file.0 'files copied to' folder
exit 0
