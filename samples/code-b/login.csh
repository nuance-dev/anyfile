#!/bin/csh -f
# Settings for a shared workstation
if ( ! $?prompt ) exit

set path = ( ~/bin /usr/local/bin $path )
set history = 500
set savehist = ( 500 merge )
set filec autolist
set noclobber
setenv EDITOR vi
setenv PAGER "less -R"

alias ll    'ls -lh \!*'
alias cd    'chdir \!*; set prompt = "`hostname -s`:$cwd:t% "'
alias extract 'tar xvf \!:1 \!:2*'

foreach dir ( ~/projects/*/env.csh )
    if ( -r $dir ) source $dir
end

@ users = `who | wc -l`
if ( $users > 1 ) then
    echo "$users people are working here."
else
    echo "You have the machine to yourself."
endif

switch ( `uname` )
    case Linux:
        alias ls 'ls --color=auto'
        breaksw
    default:
        unalias ls
endsw
