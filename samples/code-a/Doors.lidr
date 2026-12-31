A door
======

A door is either open or closed, and only an open door can be closed.

> module Doors
>
> data State = Opened | Closed

The type of an action says what the door is like before and after.

> data Door : State -> State -> Type where
>   Open  : Door Closed Opened
>   Close : Door Opened Closed
>   Ring  : Door Closed Closed
>   (>>)  : Door a b -> Door b c -> Door a c

Ring first, then go in, then close it behind you:

> visit : Door Closed Closed
> visit = do
>   Ring
>   Open
>   Close
