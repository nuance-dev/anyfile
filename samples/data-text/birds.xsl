<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="html" indent="yes"/>
  <xsl:param name="season" select="'spring'"/>

  <!-- One page for every list of birds -->
  <xsl:template match="/birds">
    <html>
      <head><title>Birds seen in <xsl:value-of select="$season"/></title></head>
      <body>
        <h1>Birds</h1>
        <xsl:for-each select="bird[@season = $season]">
          <xsl:sort select="name"/>
          <xsl:apply-templates select="."/>
        </xsl:for-each>
      </body>
    </html>
  </xsl:template>

  <xsl:template match="bird">
    <p class="{@family}">
      <b><xsl:value-of select="name"/></b>
      <xsl:if test="count(sighting) &gt; 3"> (common)</xsl:if>
      <xsl:text>, </xsl:text>
      <xsl:value-of select="sum(sighting/@number)"/> seen
    </p>
  </xsl:template>
</xsl:stylesheet>
