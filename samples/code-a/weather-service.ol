from console import Console
from string_utils import StringUtils

type ForecastRequest {
    city: string
    days?: int( ranges( [1, 7] ) )
}

type Forecast {
    city: string
    temperatures[1, 7]: double
}

interface WeatherInterface {
    RequestResponse:
        forecast( ForecastRequest )( Forecast ) throws UnknownCity( string )
}

service Weather {
    execution: concurrent
    embed Console as console

    inputPort Web {
        location: "socket://localhost:8080"
        protocol: http { format = "json" }
        interfaces: WeatherInterface
    }

    init { known.("Bologna") = 21.5 }

    main {
        forecast( request )( response ) {
            if ( !is_defined( known.(request.city) ) )
                throw( UnknownCity, request.city )
            response.city = request.city
            for ( i = 0, i < request.days, i++ )
                response.temperatures[i] = known.(request.city) + i
            println@console( "Asked about " + request.city )()
        }
    }
}
