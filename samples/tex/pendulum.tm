<TeXmacs|2.1.1>

<style|<tuple|article|std-latex>>

<\body>
  <\hide-preamble>
    <assign|amp|<macro|<math|\<theta\><rsub|0>>>>
  </hide-preamble>

  <doc-data|<doc-title|How late is a wide swing?>|<doc-author|<author-data|<author-name|A.
  Sample>|<author-affiliation|Institute of Open Skies>>>|<doc-date|4 March 2026>>

  <abstract-data|<\abstract>
    A pendulum clock keeps time only because its swing is small. We give the
    exact period for a swing of any width.
  </abstract>>

  <section|The equation>

  A weight on a rod of length <math|\<ell\>> obeys

  <\equation>
    <label|motion><wide|\<theta\>|\<ddot\>>+<frac|g|\<ell\>>*sin
    \<theta\>=0.
  </equation>

  For small angles <math|sin \<theta\>\<approx\>\<theta\>>, and every swing
  takes the <em|same> time <math|T<rsub|0>=2*\<pi\>*<sqrt|\<ell\>/g>>.<footnote|Galileo
  is said to have noticed it in Pisa.>

  <section|The exact period>

  Energy is conserved, so <eqref|motion> can be integrated once. With
  <math|k=sin <around*|(|\<theta\><rsub|0>/2|)>>,

  <\eqnarray*>
    <tformat|<table|<row|<cell|T>|<cell|=>|<cell|4*<sqrt|<frac|\<ell\>|g>>*<big|int><rsub|0><rsup|\<pi\>/2><frac|\<mathd\>\<varphi\>|<sqrt|1-k<rsup|2>*sin<rsup|2>
    \<varphi\>>>>>|<row|<cell|>|<cell|=>|<cell|T<rsub|0>*<around*|(|1+<frac|\<theta\><rsub|0><rsup|2>|16>+<frac|11*\<theta\><rsub|0><rsup|4>|3072>+\<cdots\>|)>.>>>>
  </eqnarray*>

  <\theorem>
    <dueto|Gauss>Let <math|M<around*|(|a,b|)>> be the arithmetic-geometric
    mean. Then <math|T=T<rsub|0>/M<around*|(|1,cos
    <frac|\<theta\><rsub|0>|2>|)>>.
  </theorem>

  <\proof>
    The integral does not change when <math|a> and <math|b> are replaced by
    <math|<frac|a+b|2>> and <math|<sqrt|a*b>>.
  </proof>

  <section|In numbers>

  <big-table|<tabular*|<tformat|<cwith|1|1|1|-1|cell-bborder|1ln>|<cwith|1|1|1|-1|cell-tborder|1ln>|<cwith|-1|-1|1|-1|cell-bborder|1ln>|<table|<row|<cell|Widest
  angle>|<cell|Longer by>|<cell|Late in a day>>|<row|<cell|2°>|<cell|0.008%>|<cell|6.6
  s>>|<row|<cell|10°>|<cell|0.19%>|<cell|164 s>>|<row|<cell|90°>|<cell|18%>|<cell|3.7 h>>>>>|A wide swing takes longer.>

  <\itemize>
    <item>A clock that swings 2° loses under seven seconds a day.

    <item>What hurts is a swing that <strong|changes>.
  </itemize>

  <\bibliography|bib|tm-plain|>
    <\bib-list|1>
      <bibitem*|1><label|bib-huygens>C.<nbsp>Huygens. <with|font-shape|italic|Horologium
      Oscillatorium>. Paris, 1673.
    </bib-list>
  </bibliography>
</body>

<\initial>
  <\collection>
    <associate|page-medium|paper>
  </collection>
</initial>
