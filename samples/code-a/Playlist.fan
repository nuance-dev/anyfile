using concurrent

** Songs, and the time they take
const class Song
{
  const Str title
  const Duration length

  new make(Str title, Duration length)
  {
    this.title  = title
    this.length = length
  }

  override Str toStr() { "$title (${length.toMin} min)" }
}

class Playlist
{
  Song[] songs := [,]

  @Operator This add(Song s) { songs.add(s); return this }

  Duration total() { songs.reduce(0sec) |Duration r, Song s->Duration| { r + s.length } }

  static Void main()
  {
    list := Playlist
    {
      Song("So What", 9min),
      Song("Blue in Green", 5min + 37sec),
    }
    list.songs.sort |a, b| { a.length <=> b.length }.each { echo(it) }
    echo("Together: $list.total.toLocale")
  }
}
