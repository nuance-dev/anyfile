#!/usr/bin/env pike
// A web server that says what time it is
constant PORT = 8080;

void handle(Protocols.HTTP.Server.Request req)
{
  Calendar.Second now = Calendar.now();
  mapping reply = ([
    "type": "text/plain; charset=utf-8",
    "data": sprintf("It is %s on %s.\n", now->format_tod(), now->format_ymd()),
  ]);
  if (req->not_query != "/")
    reply = ([ "error": 404, "data": "Nothing here\n" ]);
  req->response_and_finish(reply);
}

int main()
{
  Protocols.HTTP.Server.Port(handle, PORT);
  write("Listening on port %d\n", PORT);
  return -1;
}
