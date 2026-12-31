module Sensors {

  @ The state of a heater
  enum HeaterState { OFF, WARMING, HOT }

  port Temperature(celsius: F32)

  @ Watches a tank and heats it when it is cold
  active component Thermostat {

    async input port tempIn: Temperature drop

    output port heaterOut: Fw.Signal

    @ Choose how warm it should be
    async command SET_TARGET(
      celsius: F32 @< The wanted temperature
    ) opcode 0x01

    event TargetSet(celsius: F32) \
      severity activity high \
      format "The target is now {.1f} degrees"

    telemetry TankTemp: F32 id 0x10 update on change

    time get port timeGetOut
  }
}
