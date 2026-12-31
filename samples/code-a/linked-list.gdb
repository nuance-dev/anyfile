# Walks a linked list and prints every value
set pagination off
set print pretty on

define plist
  set $node = $arg0
  set $count = 0
  while $node
    printf "%3d  %p  %d\n", $count, $node, $node->value
    set $node = $node->next
    set $count = $count + 1
  end
  printf "%d nodes\n", $count
end

document plist
Print a singly linked list.
Usage: plist HEAD
end

break list_remove
commands
  silent
  plist list_head
  continue
end

run
