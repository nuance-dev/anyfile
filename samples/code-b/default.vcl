vcl 4.1;

import std;

backend shop {
    .host = "10.0.0.12";
    .port = "8080";
    .probe = { .url = "/health"; .interval = 5s; .timeout = 1s; .window = 5; .threshold = 3; }
}

acl purgers { "localhost"; "10.0.0.0"/24; }

sub vcl_recv {
    if (req.method == "PURGE") {
        if (!client.ip ~ purgers) { return (synth(405, "Not allowed")); }
        return (purge);
    }
    if (req.url ~ "\.(css|js|png|jpg|svg|woff2)(\?.*)?$") {
        unset req.http.Cookie;
        return (hash);
    }
    if (req.http.Authorization || req.http.Cookie ~ "session=") { return (pass); }
}

sub vcl_backend_response {
    set beresp.grace = 6h;
    if (bereq.url ~ "\.(css|js)$") { set beresp.ttl = 7d; }
}

sub vcl_deliver {
    set resp.http.X-Cache = obj.hits > 0 ? "HIT" : "MISS";
}
