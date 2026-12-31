# The largest files under a folder, as a table
def largest [
    path: path = .    # where to look
    --count (-n): int = 10
] {
    ls ...(glob $"($path)/**/*" --no-dir)
    | where size > 1mb
    | sort-by size --reverse
    | first $count
    | select name size modified
    | update modified {|row| $row.modified | format date "%Y-%m-%d" }
}

def main [path: path = "."] {
    let files = (largest $path)
    print $files
    print $"In total: ($files | get size | math sum)"
}
