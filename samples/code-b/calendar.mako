<%inherit file="base.html"/>
<%namespace name="widgets" file="widgets.html"/>
<%!
    import calendar
    from datetime import date
%>
<%page args="year, month, events"/>
<%
    weeks = calendar.monthcalendar(year, month)
    today = date.today()
%>
<%def name="cell(day)">
    % if day:
        <td class="${'today' if date(year, month, day) == today else ''}">
            ${day}
            % for event in events.get(day, []):
                <span title="${event.name | h}">${widgets.icon(event.kind)}</span>
            % endfor
        </td>
    % else:
        <td></td>
    % endif
</%def>

<h1>${calendar.month_name[month]} ${year}</h1>
<table>
    ## one row for every week
    % for week in weeks:
        <tr>
            % for day in week:
                ${cell(day)}
            % endfor
        </tr>
    % endfor
</table>
