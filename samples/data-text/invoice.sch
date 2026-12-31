<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt2">
  <title>Checks for a simple invoice</title>
  <pattern id="totals">
    <title>Totals</title>
    <p>The arithmetic has to work out.</p>
    <rule context="invoice">
      <assert test="number(total) = sum(line/amount)">The total must equal the sum of the lines, but it is <value-of select="total"/>.</assert>
      <assert test="count(line) &gt; 0">An invoice needs at least one line.</assert>
    </rule>
    <rule context="line">
      <assert test="number(amount) = number(price) * number(quantity)">The amount of a line is its price times its quantity.</assert>
      <report test="number(quantity) = 0">This line has a quantity of zero.</report>
    </rule>
  </pattern>
  <pattern id="dates">
    <title>Dates</title>
    <rule context="invoice/due">
      <assert test="xs:date(.) ge xs:date(../issued)">An invoice cannot be due before it is issued.</assert>
    </rule>
  </pattern>
</schema>
