app: vscode
language: en
-
tag(): user.tabs

# Moving about
go line <number>: edit.jump_line(number)
go back: key(ctrl-alt--)
(find | search) file [<user.text>]:
    key(ctrl-p)
    sleep(50ms)
    insert(text or "")

# Shaping text
wrap that <user.formatters>:
    selected = edit.selected_text()
    insert(user.formatted_text(selected, formatters))
duplicate line: key(shift-alt-down)
comment that: key(ctrl-/)

settings():
    key_wait = 2
    speech.timeout = 0.3
