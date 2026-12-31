-- Counts words in a pile of books
books = LOAD '/data/books/*.txt' USING TextLoader() AS (line:chararray);

words = FOREACH books GENERATE FLATTEN(TOKENIZE(LOWER(line), ' .,;:!?"()')) AS word;
kept  = FILTER words BY SIZE(word) > 3 AND NOT (word MATCHES '.*[0-9].*');

grouped = GROUP kept BY word PARALLEL 8;
counts  = FOREACH grouped GENERATE group AS word, COUNT_STAR(kept) AS n;

ranked = ORDER counts BY n DESC, word ASC;
best   = LIMIT ranked 100;

DUMP best;
STORE counts INTO '/data/out/wordcount' USING PigStorage('\t');
