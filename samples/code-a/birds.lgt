% Which bird is it?
:- protocol(descriptor).
    :- public(order/1).
    :- public(voice/1).
:- end_protocol.

:- object(bird, implements(descriptor)).
    :- info([
        version is 1:0:0,
        comment is 'What every bird has.'
    ]).
    order(unknown).
    voice(silence).
:- end_object.

:- object(owl, extends(bird)).
    order(strigiformes).
    voice(hoot).
:- end_object.

:- object(raven, extends(bird)).
    order(passeriformes).
    voice(croak).
:- end_object.

:- object(expert).
    :- public(identify/2).
    :- uses(list, [member/2]).

    identify(Voice, Bird) :-
        member(Bird, [owl, raven]),
        Bird::voice(Voice).
:- end_object.
