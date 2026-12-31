# What a server is, and one server
let Port | doc "A port number" = std.contract.from_predicate (fun p => p > 0 && p < 65536) in
let Server = {
  name | String,
  port | Port | default = 8080,
  replicas | Number | default = 1,
  tags | Array String | default = [],
} in
{
  servers = [
    { name = "web", port = 443, replicas = 3, tags = ["public"] },
    { name = "cache", port = 6379 },
  ] | Array Server,
  total = std.array.fold_left (fun sum s => sum + s.replicas) 0 servers,
}
