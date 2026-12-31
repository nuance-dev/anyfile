-- The three busiest hours of every weekday, last 90 days
WITH hourly AS (
    SELECT
        EXTRACT(ISODOW FROM visited_at) AS weekday,
        EXTRACT(HOUR   FROM visited_at) AS hour,
        COUNT(*)                        AS visits,
        COUNT(DISTINCT visitor_id)      AS visitors
    FROM visits
    WHERE visited_at >= CURRENT_DATE - INTERVAL '90 days'
      AND NOT is_robot
    GROUP BY 1, 2
),
ranked AS (
    SELECT
        hourly.*,
        RANK() OVER (PARTITION BY weekday ORDER BY visits DESC) AS place,
        ROUND(100.0 * visits / SUM(visits) OVER (PARTITION BY weekday), 1) AS share
    FROM hourly
)
SELECT
    CASE weekday
        WHEN 1 THEN 'Monday'   WHEN 2 THEN 'Tuesday' WHEN 3 THEN 'Wednesday'
        WHEN 4 THEN 'Thursday' WHEN 5 THEN 'Friday'  WHEN 6 THEN 'Saturday'
        ELSE 'Sunday'
    END AS day,
    hour, visits, visitors, share
FROM ranked
WHERE place <= 3
ORDER BY weekday, place;
