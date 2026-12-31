/* Splits a web address into its parts */
#include <stdio.h>
#include <string.h>

%%{
    machine url;

    action mark   { mark = p; }
    action scheme { printf("scheme %.*s\n", (int)(p - mark), mark); }
    action host   { printf("host   %.*s\n", (int)(p - mark), mark); }
    action port   { printf("port   %.*s\n", (int)(p - mark), mark); }
    action path   { printf("path   %.*s\n", (int)(p - mark), mark); }

    scheme = ("http" "s"?) >mark %scheme;
    host   = ([a-z0-9\-.]+) >mark %host;
    port   = (digit+) >mark %port;
    path   = ("/" [^ ?#]*) >mark %path;

    main := scheme "://" host (":" port)? path? '\n';
}%%

%% write data;

int main(int argc, char **argv) {
    char *p = argv[1], *pe = p + strlen(p), *mark = 0;
    int cs;
    %% write init;
    %% write exec;
    return cs < url_first_final;
}
