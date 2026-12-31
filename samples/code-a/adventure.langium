grammar Adventure

entry World:
    'world' name=STRING
    (rooms+=Room | items+=Item)*;

Room:
    'room' name=ID '{'
        'text' description=STRING
        ('exit' exits+=Exit)*
    '}';

Exit:
    direction=Direction 'to' target=[Room:ID] ('needs' key=[Item:ID])?;

Item:
    'item' name=ID ('in' place=[Room:ID])?;

Direction returns string:
    'north' | 'south' | 'east' | 'west';

hidden terminal WS: /\s+/;
terminal ID: /[_a-zA-Z][\w_]*/;
terminal STRING: /"(\\.|[^"\\])*"/;
hidden terminal SL_COMMENT: /\/\/[^\n\r]*/;
