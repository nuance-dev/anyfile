CREATE KEYSPACE IF NOT EXISTS greenhouse
  WITH replication = {'class': 'NetworkTopologyStrategy', 'eu-west': 3};

USE greenhouse;

-- One partition for each sensor and day, newest first
CREATE TABLE IF NOT EXISTS readings (
    sensor_id   uuid,
    day         date,
    measured_at timestamp,
    temperature decimal,
    humidity    decimal,
    tags        map<text, text>,
    PRIMARY KEY ((sensor_id, day), measured_at)
) WITH CLUSTERING ORDER BY (measured_at DESC)
  AND default_time_to_live = 7776000
  AND compaction = {'class': 'TimeWindowCompactionStrategy', 'compaction_window_size': 1};

SELECT measured_at, temperature, humidity
  FROM readings
 WHERE sensor_id = 5b6962dd-3f90-4c93-8f61-eabfa4a803e2
   AND day = '2024-05-01'
   AND measured_at >= '2024-05-01 06:00:00+0000'
 LIMIT 100;
