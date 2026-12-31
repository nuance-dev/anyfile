use namespace HH\Lib\{C, Str, Vec};

enum Mood: string {
  HAPPY = 'happy';
  TIRED = 'tired';
}

final class Friend {
  public function __construct(
    private string $name,
    private ?Mood $mood = null,
  ) {}

  public async function greetAsync(): Awaitable<string> {
    await \HH\Asio\usleep(1000);
    return Str\format('Hello, %s! You look %s.', $this->name, $this->mood ?? 'fine');
  }
}

<<__EntryPoint>>
async function main_async(): Awaitable<void> {
  $friends = vec[new Friend('Ada', Mood::HAPPY), new Friend('Alan')];
  $lines = await Vec\map_async($friends, async $f ==> await $f->greetAsync());
  foreach ($lines as $line) {
    echo $line."\n";
  }
  echo C\count($lines)." friends\n";
}
