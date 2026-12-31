SET hive.exec.dynamic.partition.mode = nonstrict;

CREATE EXTERNAL TABLE IF NOT EXISTS sessions (
    session_id STRING,
    pages      ARRAY<STRUCT<url: STRING, seconds: INT>>,
    device     MAP<STRING, STRING>
)
PARTITIONED BY (day STRING)
STORED AS ORC
LOCATION '/warehouse/sessions';

INSERT OVERWRITE TABLE page_times PARTITION (day)
SELECT
    page.url,
    device['kind']                        AS device_kind,
    COUNT(*)                              AS views,
    PERCENTILE_APPROX(page.seconds, 0.5)  AS median_seconds,
    day
FROM sessions
LATERAL VIEW EXPLODE(pages) p AS page
WHERE day BETWEEN '2024-05-01' AND '2024-05-07'
GROUP BY page.url, device['kind'], day
HAVING COUNT(*) > 100;
