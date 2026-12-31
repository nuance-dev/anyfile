# Commits per person and day, from the GitHub API
#   curl .../commits | jq -rf commits.jq

def day: .commit.author.date | fromdateiso8601 | strftime("%Y-%m-%d");
def bar($n): "#" * ([$n, 40] | min);

[ .[] | select(.parents | length < 2) | { who: (.author.login // "unknown"), day: day } ]
| group_by(.who)
| map({ who: .[0].who, total: length, days: (map(.day) | unique | length) })
| sort_by(-.total)
| .[:10][]
| "\(.who)\t\(.total)\t\(.days) days\t\(bar(.total))"
