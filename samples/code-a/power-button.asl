DefinitionBlock ("", "SSDT", 2, "SAMPLE", "PwrBtn", 0x00000001)
{
    External (_SB.PCI0, DeviceObj)

    Scope (\_SB)
    {
        Device (PWRB)
        {
            Name (_HID, EisaId ("PNP0C0C"))  // Power Button Device
            Name (LAST, Zero)

            Method (_STA, 0, NotSerialized)
            {
                If (_OSI ("Linux"))
                {
                    Return (0x0F)
                }
                Return (0x0B)
            }

            Method (PRES, 1, Serialized)
            {
                LAST = Arg0
                Notify (PWRB, 0x80)  // Status Change
            }
        }
    }
}
