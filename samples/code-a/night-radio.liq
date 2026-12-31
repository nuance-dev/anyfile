#!/usr/bin/liquidsoap
# A radio station that never sleeps
settings.log.level := 3

songs   = playlist(mode="randomize", reload=3600, "~/radio/music")
jingles = playlist("~/radio/jingles")
quiet   = playlist("~/radio/night")
silence = single("~/radio/sorry.mp3")

def crossfade_softly(a, b)
  add(normalize=false, [fade.in(duration=3., b.source), fade.out(duration=3., a.source)])
end

radio = switch(track_sensitive=true, [
  ({23h-6h}, quiet),
  ({true}, rotate(weights=[1, 5], [jingles, songs]))
])
radio = cross(duration=3., crossfade_softly, radio)
radio = fallback(track_sensitive=false, [radio, silence])

radio.on_metadata(fun (m) -> print("Now playing: #{m["title"]}"))

output.icecast(
  %mp3(bitrate=192),
  host="localhost", port=8000, password=environment.get("ICECAST_PASSWORD"),
  mount="night.mp3", radio
)
