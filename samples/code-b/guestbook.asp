<%@ Language="VBScript" CodePage=65001 %>
<% Option Explicit
   Dim conn, rs, name, message

   Set conn = Server.CreateObject("ADODB.Connection")
   conn.Open "Provider=Microsoft.Jet.OLEDB.4.0;Data Source=" & Server.MapPath("guestbook.mdb")

   If Request.ServerVariables("REQUEST_METHOD") = "POST" Then
     name = Trim(Request.Form("name"))
     message = Trim(Request.Form("message"))
     If Len(name) > 0 Then
       Dim cmd : Set cmd = Server.CreateObject("ADODB.Command")
       Set cmd.ActiveConnection = conn
       cmd.CommandText = "INSERT INTO entries (name, message) VALUES (?, ?)"
       cmd.Execute , Array(name, message)
       Response.Redirect "guestbook.asp"
     End If
   End If

   Set rs = conn.Execute("SELECT TOP 20 * FROM entries ORDER BY id DESC")
%>
<html>
<body bgcolor="#ffffcc">
  <h1>My guestbook</h1>
  <% Do Until rs.EOF %>
    <p><b><%= Server.HTMLEncode(rs("name")) %></b>: <%= Server.HTMLEncode(rs("message")) %></p>
  <% rs.MoveNext
     Loop
     rs.Close : conn.Close %>
  <form method="post">
    Name <input name="name"> Message <input name="message"> <input type="submit" value="Sign">
  </form>
</body>
</html>
