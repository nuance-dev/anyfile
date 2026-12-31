function fish_prompt --description 'Folder, branch and a small arrow'
    set -l last $status
    set -l branch (git branch --show-current 2>/dev/null)

    set_color cyan
    echo -n (prompt_pwd --full-length-dirs 2)

    if test -n "$branch"
        set_color magenta
        echo -n " $branch"
        if not git diff --quiet 2>/dev/null
            set_color yellow
            echo -n "*"
        end
    end

    test $last -eq 0; and set_color green; or set_color red
    echo -n ' ❯ '
    set_color normal
end

function mkcd --argument-names dir
    mkdir -p $dir; and cd $dir
end

abbr --add gs git status --short
abbr --add --position anywhere L '| less'
bind \cg 'commandline -r "git commit -m \"\""; commandline -C 15'
