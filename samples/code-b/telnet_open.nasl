if (description)
{
  script_id(990001);
  script_version("1.2");
  script_name(english:"Telnet service is enabled");
  script_summary(english:"Looks for a telnet banner");
  script_category(ACT_GATHER_INFO);
  script_family(english:"General");
  script_require_ports("Services/telnet", 23);
  exit(0);
}

include("telnet_func.inc");

port = get_kb_item("Services/telnet");
if (!port) port = 23;
if (!get_port_state(port)) exit(0);

banner = get_telnet_banner(port:port);
if (banner)
{
  report = string("The remote host answers on port ", port, " with:\n\n", banner);
  security_note(port:port, data:report);
}
