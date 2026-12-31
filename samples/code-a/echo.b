implement Echo;

include "sys.m";
	sys: Sys;
include "draw.m";

Echo: module
{
	init: fn(ctxt: ref Draw->Context, argv: list of string);
};

# Repeats what it is told, for Inferno
init(nil: ref Draw->Context, argv: list of string)
{
	sys = load Sys Sys->PATH;

	line := "";
	for (args := tl argv; args != nil; args = tl args) {
		if (line != "")
			line += " ";
		line += hd args;
	}

	c := chan of string;
	spawn shout(c, line);
	sys->print("%s\n%s\n", line, <-c);
}

shout(c: chan of string, s: string)
{
	c <-= s + "!";
}
