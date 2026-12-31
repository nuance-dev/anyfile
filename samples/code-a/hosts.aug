(* Parses /etc/hosts *)
module Hosts =
  autoload xfm

  let word = /[^# \n\t]+/
  let sep_tab = Util.del_ws_tab
  let sep_spc = Util.del_ws_spc
  let eol = Util.comment_or_eol
  let indent = Util.indent

  let record = [ seq "host" . indent .
                   [ label "ipaddr" . store word ] . sep_tab .
                   [ label "canonical" . store word ] .
                   [ label "alias" . sep_spc . store word ]* . eol ]

  let lns = ( Util.empty | Util.comment | record ) *

  let xfm = transform lns (incl "/etc/hosts")
