import { decodeText } from '../../core/bytes.ts';
import { looksText } from '../../core/detect.ts';
import type { Open } from '../../core/types.ts';
import { ends, rows } from './meta.ts';

// Which colouring each language gets. Languages without one of their own borrow from a relative with the same comments, strings and keywords; those with no relative stay plain.
const lang: Record<string, string> = {};
for (const s of `1c-bsl=bsl genero=sql ioke=ini aleo=rust 4d=cpp abap=abap abap-cds=sql abnf=abnf actionscript=actionscript-3 ada=ada agda=agda agda-literate=latex ags-script=cpp aidl=java aiken=gleam al=al algol=pascal alloy=typescript ampl=python angelscript=cpp
answer-set=prolog antlers=blade apex=apex apl=apl applescript=applescript apps-script=javascript arc-lang=clojure arkts=typescript acpi-source=c antlr=java asn1-notation=ada aspectj=java astro=astro ats=ocaml augeas=ocaml autohotkey=ahk2 autoit=ahk2 autolisp=common-lisp
avisynth=python avro-idl=java awk=awk b-lang=c b-method=c b4x=vb ballerina=ballerina baml=baml basic=vb bcpl=cpp beef=csharp bend=python berry=berry bicep=bicep bison=c blitzbasic=ahk2 blitzmax=vb bluespec-classic=elm boo=python boogie=csharp
brighterscript=vb brightscript=vb c=c c2hs=haskell c3=c3 cabal=haskell cadence=cadence cairo=cairo cairo-zero=python cameligo=ocaml cangjie=kotlin cap-cds=typescript capnp=python carbon=rust cartocss=less cedar=rust ceylon=java chapel=chapel charity=prolog
chuck=cpp circom=solidity clarion=vb clarity=clarity clean=scala click-router=cpp clips=common-lisp cl-ibm=c clojure=clojure clojurescript=clojure clue=rust cobol=cobol coffeescript=coffee coffeescript-literate=markdown common-lisp=common-lisp cwl=yaml
component-pascal=pascal cool=coq cpp=cpp arduino=cpp crystal=crystal csharp=csharp csound-orchestra=asm csound-score=asm css=css cuda=cpp curry=haskell cweb=tex cycript=javascript d=d dafny=csharp dart=dart daslang=cpp dataflex=vb dataweave=typescript
denizenscript=yaml dml-device=c dm=dream-maker dogescript=javascript dtrace=c dune=scheme dylan=scala e-lang=python easycrypt=coq ebnf=ocaml ec-lang=cpp ecl=pascal eclipse-clp=prolog eiffel=ada elixir=elixir elm=elm emacs-lisp=emacs-lisp erlang=erlang
euphoria=lua fsharp=fsharp fstar=fsharp fantom=java faust=cpp fennel=fennel flix=scala fortran=fortran-free-form fortran-fixed=fortran-fixed-form fpp=python freebasic=vb frege=purescript futhark=haskell gamemaker=javascript gaml=java
gap=python gcc-machine=common-lisp gdb=shellscript gdscript=gdscript genie-lang=genie genshi=xml gherkin=gherkin gleam=gleam glimmer-js=glimmer-js glimmer-ts=glimmer-ts gno=go go=go golo=python gosu=typescript grace=typescript
grammatical-framework=haskell groovy=groovy gsp=html gsc=c hack=hack harbour=c hare=rust haskell=haskell haskell-literate=latex haxe=haxe holyc=cpp hurl=hurl hy=hy icon-lang=awk idl=ini idris=elm idris-literate=markdown igor-procedure=cpp
il-assembly=csharp imagej-macro=javascript imba=imba imhex-pattern=cpp inform-6=ini inno-setup=ini io-lang=javascript isabelle=ocaml ispc=c jac=python jai=odin janet=janet jasmin=asm jass=javascript java=java javascript=javascript jflex=java jison=jison
jison-lex=c jolie=typescript jsligo=typescript jsx=jsx jte=html julia=julia k-framework=rust kaitai=yaml kakoune=shellscript kcl=python kerboscript=javascript koka=rust kolmafia=java kotlin=kotlin kvlang=yaml lambdapi=rust langium=typescript lark=typescript
lasso=php lean=lean lean-3=lean leo=rust less=less lex=c lfe=common-lisp ligolang=typescript lilypond=latex limbo=awk linker-script=c liquidsoap=ruby livecode=sql livescript=coffee llvm=llvm llvm-tablegen=cpp lobster=scala logo-turtle=logo
logos=objective-c logtalk=prolog lsfusion=java lsl=c lua=lua luau=luau lumerical=python`.split(/\s+/)) { const [a, b] = s.split('='); lang[a] = b; }

const open: Open = (id, { name, bytes }) => {
  const r = rows.find(x => x.id === id); if (!r || !looksText(bytes)) throw new Error('This is not a text file.');
  const text = decodeText(bytes).replace(/^\ufeff/, '');
  if (text.slice(0, 4096).includes('\0')) throw new Error('This is not a text file.');
  if (r.only && ends(r, name) && !text.startsWith('#!') && !r.is!.test(text.slice(0, 200000))) throw new Error(`This is not ${r.name}.`);
  let n = text ? 1 : 0; for (let i = text.indexOf('\n'); i >= 0 && i < text.length - 1; i = text.indexOf('\n', i + 1)) n++;
  return { view: { kind: 'text', text, lang: id === 'c' && /^\s*(@interface|@protocol|#import)\b/m.test(text.slice(0, 20000)) ? 'objective-c' : lang[id] ?? 'text' }, facts: { Lines: n } };
};
export default open;
