<%@ page import="org.example.Book" %>
<!DOCTYPE html>
<html>
<head>
  <meta name="layout" content="main"/>
  <title><g:message code="book.list" default="Books"/></title>
</head>
<body>
  <g:if test="${flash.message}">
    <p class="message">${flash.message}</p>
  </g:if>

  <table>
    <tr>
      <g:sortableColumn property="title" title="Title"/>
      <g:sortableColumn property="year" title="Year"/>
    </tr>
    <g:each in="${books}" status="i" var="book">
      <tr class="${i % 2 == 0 ? 'even' : 'odd'}">
        <td><g:link action="show" id="${book.id}">${book.title.encodeAsHTML()}</g:link></td>
        <td><g:formatNumber number="${book.year}" format="0000"/></td>
      </tr>
    </g:each>
  </table>
  <g:paginate total="${Book.count()}"/>
</body>
</html>
