module Clock exposing (main)

import Browser
import Html exposing (Html)
import Svg exposing (circle, line, svg)
import Svg.Attributes exposing (..)
import Task
import Time


type alias Model =
    { zone : Time.Zone, time : Time.Posix }


type Msg
    = Tick Time.Posix
    | GotZone Time.Zone


main : Program () Model Msg
main =
    Browser.element
        { init = \_ -> ( Model Time.utc (Time.millisToPosix 0), Task.perform GotZone Time.here )
        , update = update
        , subscriptions = \_ -> Time.every 1000 Tick
        , view = view
        }


update : Msg -> Model -> ( Model, Cmd Msg )
update msg model =
    case msg of
        Tick now ->
            ( { model | time = now }, Cmd.none )

        GotZone zone ->
            ( { model | zone = zone }, Cmd.none )


view : Model -> Html Msg
view { zone, time } =
    svg [ viewBox "0 0 400 400", width "400" ]
        [ circle [ cx "200", cy "200", r "120", fill "#1293D8" ] []
        , hand 6 60 (toFloat (modBy 12 (Time.toHour zone time)) / 12)
        , hand 6 90 (toFloat (Time.toMinute zone time) / 60)
        , hand 3 90 (toFloat (Time.toSecond zone time) / 60)
        ]


hand : Int -> Float -> Float -> Html msg
hand thickness length turn =
    let
        t =
            2 * pi * (turn - 0.25)
    in
    line
        [ x1 "200"
        , y1 "200"
        , x2 (String.fromFloat (200 + length * cos t))
        , y2 (String.fromFloat (200 + length * sin t))
        , stroke "white"
        , strokeWidth (String.fromInt thickness)
        ]
        []
