<%@ page contentType="text/html;charset=UTF-8" language="java" %>
<%@ taglib prefix="c" uri="jakarta.tags.core" %>
<%@ taglib prefix="fmt" uri="jakarta.tags.fmt" %>
<%!
    private static final int PAGE = 20;
    private String shorten(String s) { return s.length() > 60 ? s.substring(0, 60) + "…" : s; }
%>
<%
    String query = request.getParameter("q");
    if (query == null || query.isBlank()) {
        response.sendRedirect("index.jsp");
        return;
    }
%>
<html>
  <head><title>Search: <c:out value="${param.q}"/></title></head>
  <body>
    <h1>${results.size()} results</h1>
    <c:choose>
      <c:when test="${empty results}"><p>Nothing found.</p></c:when>
      <c:otherwise>
        <ol>
          <c:forEach items="${results}" var="r" end="<%= PAGE %>">
            <li><a href="${r.url}"><c:out value="${r.title}"/></a>
                <fmt:formatDate value="${r.date}" pattern="d MMM yyyy"/></li>
          </c:forEach>
        </ol>
      </c:otherwise>
    </c:choose>
  </body>
</html>
