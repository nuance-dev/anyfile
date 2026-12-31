<?xml version="1.0"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml"
      xmlns:py="http://genshi.edgewall.org/">
  <?python
    title = "Guest book"
  ?>
  <head><title py:content="title">Title</title></head>
  <body>
    <h1>${title}</h1>
    <ol py:if="entries">
      <li py:for="entry in reversed(entries)" class="${entry.new and 'new' or None}">
        <b>${entry.name}</b>
        <py:choose test="len(entry.text)">
          <i py:when="0">said nothing</i>
          <span py:otherwise="">${entry.text}</span>
        </py:choose>
      </li>
    </ol>
    <p py:if="not entries">Be the first to write something.</p>
  </body>
</html>
