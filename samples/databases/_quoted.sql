PRAGMA page_size = 512;
CREATE TABLE "log(2025" (
  "" INTEGER PRIMARY KEY,
  "select" TEXT,
  [comma,here] BLOB,
  "a""b" TEXT DEFAULT 'as (literal)',
  `tick``name` INTEGER DEFAULT 'primary key'
);
INSERT INTO "log(2025" VALUES
  (17, NULL, X'', '', NULL),
  (42, 'NULL', X'00FF0180', 'café', 0),
  (50, '', NULL, NULL, 1);
CREATE TABLE packets (
  "bytes" BLOB,
  "key)part" INTEGER,
  "雪,山" TEXT,
  note TEXT,
  PRIMARY KEY ("雪,山", "key)part")
) WITHOUT ROWID;
INSERT INTO packets VALUES
  (X'1234', 9, 'B', NULL),
  (zeroblob(1024), 5, 'A', 'first');
CREATE TABLE status (
  "primary key" INTEGER DEFAULT 'primary key',
  "as (" TEXT DEFAULT 'as (x)',
  "check" BLOB
);
INSERT INTO status VALUES (NULL, 'present', X'F0');
CREATE VIEW reports AS SELECT * FROM packets;
