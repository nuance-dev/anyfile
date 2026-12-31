import "pe"

rule Packed_Executable
{
    meta:
        description = "A Windows program that looks packed"
        severity    = 40

    strings:
        $upx0 = "UPX0"
        $upx1 = "UPX1"
        $stub = { 60 BE ?? ?? ?? 00 8D BE ?? ?? ?? FF 57 }
        $url  = /https?:\/\/[a-z0-9.\-]{4,40}\/[a-z]{1,8}\.exe/ nocase ascii wide

    condition:
        uint16(0) == 0x5A4D and
        filesize < 5MB and
        (all of ($upx*) or $stub) and
        for any section in pe.sections : (section.raw_data_size == 0) and
        #url < 3
}

rule Eicar_Test_Name
{
    strings:
        $name = "ANTIVIRUS-TEST-FILE" fullword
    condition:
        $name and filesize < 200
}
