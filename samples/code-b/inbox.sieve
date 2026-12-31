require ["fileinto", "imap4flags", "date", "relational", "vacation"];

# Newsletters have their own place
if anyof (
    exists "List-Unsubscribe",
    header :contains "Precedence" ["bulk", "list"]
) {
    fileinto "Newsletters";
    stop;
}

# Receipts, already read
if header :contains "Subject" ["receipt", "invoice", "your order"] {
    addflag "\\Seen";
    fileinto "Receipts";
    stop;
}

# Away for the summer
if allof (
    currentdate :value "ge" "date" "2024-08-01",
    currentdate :value "le" "date" "2024-08-15"
) {
    vacation :days 7 :subject "Away until the 16th"
        "Thank you for writing. I will read this when I am back.";
}
