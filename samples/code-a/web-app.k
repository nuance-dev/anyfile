import regex

schema Server:
    """A web server and how many of it."""
    name: str
    image: str
    replicas: int = 1
    port: int = 8080
    labels: {str:str} = {app = name}

    check:
        0 < replicas <= 10, "between one and ten, please"
        regex.match(name, "^[a-z-]+$"), "small letters only"

schema Production(Server):
    replicas = 3

shop: Production {
    name = "shop"
    image = "example/shop:1.4"
    labels.team = "sales"
}

ports = [s.port for s in [shop] if s.replicas > 1]
