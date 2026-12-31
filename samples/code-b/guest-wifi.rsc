# RouterOS script: a separate network for guests
:local bridge "bridge-guest"
:local net "192.168.50"

/interface bridge add name=$bridge comment="Guests"
/interface wireless security-profiles add name=guest mode=dynamic-keys \
    authentication-types=wpa2-psk wpa2-pre-shared-key="change-me-please"
/interface wireless add master-interface=wlan1 name=wlan-guest ssid="Guests" \
    security-profile=guest disabled=no
/interface bridge port add bridge=$bridge interface=wlan-guest

/ip address add address="$net.1/24" interface=$bridge
/ip pool add name=guest-pool ranges="$net.10-$net.200"
/ip dhcp-server add name=guest-dhcp interface=$bridge address-pool=guest-pool disabled=no
/ip dhcp-server network add address="$net.0/24" gateway="$net.1" dns-server=9.9.9.9

:foreach lan in={"192.168.88.0/24"; "10.0.0.0/8"} do={
    /ip firewall filter add chain=forward src-address="$net.0/24" dst-address=$lan action=drop
}
:put "Guest network is ready"
