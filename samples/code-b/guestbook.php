<?php
declare(strict_types=1);

final class Guestbook
{
    public function __construct(private PDO $db) {}

    public function sign(string $name, string $message): void
    {
        $this->db->prepare('INSERT INTO entries (name, message) VALUES (?, ?)')
            ->execute([trim($name), trim($message)]);
    }

    /** @return iterable<array{name: string, message: string, at: string}> */
    public function latest(int $count = 20): iterable
    {
        yield from $this->db->query("SELECT * FROM entries ORDER BY at DESC LIMIT $count");
    }
}

$book = new Guestbook(new PDO('sqlite:guestbook.db'));
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $book->sign($_POST['name'] ?? '', $_POST['message'] ?? '');
}
?>
<h1>Guestbook</h1>
<?php foreach ($book->latest() as $entry): ?>
  <p>
    <strong><?= htmlspecialchars($entry['name']) ?></strong>
    <?= nl2br(htmlspecialchars($entry['message'])) ?>
  </p>
<?php endforeach ?>
