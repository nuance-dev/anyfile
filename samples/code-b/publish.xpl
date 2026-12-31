<?xml version="1.0" encoding="UTF-8"?>
<p:declare-step xmlns:p="http://www.w3.org/ns/xproc" version="3.0" name="publish">
  <!-- Reads a manual, checks it, and writes one page for each chapter -->
  <p:input port="source" primary="true"/>
  <p:output port="result" sequence="true"/>
  <p:option name="target" select="'out/'"/>

  <p:validate-with-relax-ng>
    <p:with-input port="schema" href="manual.rng"/>
  </p:validate-with-relax-ng>

  <p:for-each>
    <p:with-input select="//chapter"/>
    <p:variable name="id" select="/chapter/@id"/>
    <p:xslt>
      <p:with-input port="stylesheet" href="chapter.xsl"/>
    </p:xslt>
    <p:store href="{$target}{$id}.html" serialization="map{'method': 'html'}"/>
  </p:for-each>
</p:declare-step>
