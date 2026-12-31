# A prompt with the branch, the time a command took and nothing else
setopt prompt_subst extended_glob
autoload -Uz vcs_info add-zsh-hook
zmodload zsh/datetime

zstyle ':vcs_info:git:*' formats ' %F{magenta}%b%f%u%c'
zstyle ':vcs_info:git:*' check-for-changes true
zstyle ':vcs_info:git:*' unstagedstr '%F{yellow}*%f'

typeset -gF _started=0
_before() { _started=$EPOCHREALTIME }
_after() {
  local -i ms=$(( _started ? (EPOCHREALTIME - _started) * 1000 : 0 ))
  _started=0
  (( ms > 2000 )) && RPROMPT="%F{242}$(( ms / 1000 ))s%f" || RPROMPT=
  vcs_info
}
add-zsh-hook preexec _before
add-zsh-hook precmd _after

PROMPT='%F{cyan}%(4~|…/%2~|%~)%f${vcs_info_msg_0_} %(?.%F{green}.%F{red})❯%f '

# Large files, newest first: big **/*
alias -g L='| less -R'
big() { print -rl -- ${^@:-**/*}(.NOmLm+10N:t) }
