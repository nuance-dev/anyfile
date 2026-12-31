<#-- The monthly letter -->
<#import "macros.ftl" as m>
<#assign month = .now?string["MMMM yyyy"]>

<#macro story title url picture="">
  <h2><a href="${url}">${title?cap_first}</a></h2>
  <#if picture?has_content><img src="${picture}" alt=""></#if>
  <#nested>
</#macro>

<@m.page title="News for ${month}">
  <p>Hello ${reader.name!"reader"},</p>

  <#list stories?sort_by("date")?reverse as s>
    <@story title=s.title url=s.url picture=s.picture!>
      <p>${s.summary?truncate(160)}</p>
    </@story>
    <#sep><hr></#sep>
  <#else>
    <p>A quiet month.</p>
  </#list>

  <#if (reader.since?date gt "2020-01-01"?date)>
    <p>Glad you joined us.</p>
  </#if>
</@m.page>
