<cfparam name="url.month" default="#month(now())#" type="integer">

<cfquery name="events" datasource="community" cachedwithin="#createTimeSpan(0, 0, 10, 0)#">
    SELECT title, starts_at, place
    FROM events
    WHERE MONTH(starts_at) = <cfqueryparam value="#url.month#" cfsqltype="cf_sql_integer">
    ORDER BY starts_at
</cfquery>

<cfoutput>
    <h1>Events in #monthAsString(url.month)#</h1>

    <cfif events.recordCount EQ 0>
        <p>Nothing this month.</p>
    <cfelse>
        <ul>
            <cfloop query="events">
                <li class="#events.currentRow MOD 2 ? 'odd' : 'even'#">
                    <b>#encodeForHTML(events.title)#</b>,
                    #dateFormat(events.starts_at, "d mmm")# at #timeFormat(events.starts_at, "HH:mm")#
                </li>
            </cfloop>
        </ul>
    </cfif>
</cfoutput>

<cfscript>
    next = url.month mod 12 + 1;
    writeOutput('<a href="events.cfm?month=#next#">#monthAsString(next)#</a>');
</cfscript>
