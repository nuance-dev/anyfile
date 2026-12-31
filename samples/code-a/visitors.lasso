[
/* Greets a visitor and lists the latest ones */

define visitor => type {
    data public name::string = 'nobody'
    data public seen::date = date

    public onCreate(name::string) => {
        .name = #name->trim&
    }

    public greeting => 'Hello, ' + .name->titlecase& + '!'
}

local(guest = visitor(web_request->param('name') || 'stranger'))
]
<h1>[#guest->greeting]</h1>
<ul>
[inline(-database='site', -table='visits', -sortfield='seen', -sortorder='descending', -maxrecords=5, -findall)]
  [records]
    <li>[field('name')] on [date(field('seen'))->format('%Q')]</li>
  [/records]
[/inline]
</ul>
