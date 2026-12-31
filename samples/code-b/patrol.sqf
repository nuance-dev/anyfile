// Sends a group round the houses near a marker
params [
    ["_group", grpNull, [grpNull]],
    ["_marker", "", [""]],
    ["_radius", 200, [0]]
];

if (isNull _group || _marker isEqualTo "") exitWith { false };

private _centre = getMarkerPos _marker;
private _houses = (nearestObjects [_centre, ["House"], _radius]) select {
    count (_x buildingPos -1) > 0
};

{
    private _wp = _group addWaypoint [getPosATL _x, 5];
    _wp setWaypointType "MOVE";
    _wp setWaypointSpeed "LIMITED";
    _wp setWaypointTimeout [10, 20, 40];
} forEach (_houses call BIS_fnc_arrayShuffle);

private _last = _group addWaypoint [_centre, 0];
_last setWaypointType "CYCLE";

hint format ["%1 houses on the round", count _houses];
true
