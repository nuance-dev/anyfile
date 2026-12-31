// The print room is on the local network, everything else goes out through the front door.
function FindProxyForURL(url, host) {
  if (isPlainHostName(host) || dnsDomainIs(host, ".plates.example")) return "DIRECT";
  if (shExpMatch(url, "http://*/archive/*")) return "PROXY archive.example:3128";
  return "PROXY proxy.example:8080; DIRECT";
}
