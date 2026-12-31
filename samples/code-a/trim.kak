# Shows trailing spaces and removes them when you save
declare-option -docstring 'clean up on save' bool trim_on_save true

define-command trim-spaces -docstring 'remove spaces at the end of lines' %{
    evaluate-commands -draft -itersel %{
        execute-keys <percent>
        try %{ execute-keys -draft 's\h+$<ret>d' }
    }
}

hook global WinCreate .* %{
    add-highlighter window/trailing regex '\h+$' 0:default,red
}

hook global BufWritePre .* %{
    evaluate-commands %sh{
        [ "$kak_opt_trim_on_save" = true ] && echo trim-spaces
    }
}

map global user t ': trim-spaces<ret>' -docstring 'trim spaces'
