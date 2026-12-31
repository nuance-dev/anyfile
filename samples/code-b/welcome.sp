#include <sourcemod>
#include <clientprefs>

#pragma semicolon 1
#pragma newdecls required

public Plugin myinfo =
{
	name = "Welcome back",
	description = "Counts visits and greets regular players",
	version = "1.1"
};

Cookie g_Visits;

public void OnPluginStart()
{
	g_Visits = new Cookie("visits", "How often you came", CookieAccess_Protected);
	RegConsoleCmd("sm_visits", Command_Visits, "Shows your visits");
}

public void OnClientCookiesCached(int client)
{
	char value[12];
	g_Visits.Get(client, value, sizeof(value));
	IntToString(StringToInt(value) + 1, value, sizeof(value));
	g_Visits.Set(client, value);
}

public Action Command_Visits(int client, int args)
{
	char value[12];
	g_Visits.Get(client, value, sizeof(value));
	PrintToChat(client, "\x04You have been here %s times.", value);
	return Plugin_Handled;
}
