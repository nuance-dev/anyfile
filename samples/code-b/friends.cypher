// People you may know: friends of friends who like the same things
MATCH (me:Person {name: $name})-[:KNOWS]-(friend)-[:KNOWS]-(other:Person)
WHERE other <> me AND NOT (me)-[:KNOWS]-(other)
WITH me, other, collect(DISTINCT friend.name) AS through

OPTIONAL MATCH (me)-[:LIKES]->(thing)<-[:LIKES]-(other)
WITH other, through, collect(DISTINCT thing.title) AS shared

RETURN other.name AS suggestion,
       through[..3] AS through,
       shared,
       size(through) + 2 * size(shared) AS score
ORDER BY score DESC, suggestion
LIMIT 10;
