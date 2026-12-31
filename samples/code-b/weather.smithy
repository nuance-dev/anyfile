$version: "2.0"

namespace example.weather

use aws.protocols#restJson1

/// Forecasts for cities around the world
@restJson1
@paginated(inputToken: "nextToken", outputToken: "nextToken", pageSize: "pageSize")
service Weather {
    version: "2024-05-01"
    resources: [City]
    operations: [GetCurrentTime]
}

resource City {
    identifiers: { cityId: CityId }
    read: GetCity
}

@pattern("^[A-Za-z0-9 ]+$")
string CityId

@readonly
@http(method: "GET", uri: "/cities/{cityId}")
operation GetCity {
    input := {
        @required
        @httpLabel
        cityId: CityId
    }
    output := {
        @required
        name: String
        coordinates: CityCoordinates
    }
    errors: [NoSuchResource]
}

structure CityCoordinates {
    @required
    latitude: Float
    @required
    longitude: Float
}

@error("client")
@httpError(404)
structure NoSuchResource {
    @required
    resourceType: String
}

@readonly
@http(method: "GET", uri: "/time")
operation GetCurrentTime {
    output := { @timestampFormat("date-time") time: Timestamp }
}
