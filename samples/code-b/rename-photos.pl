#!/usr/bin/env perl
use strict;
use warnings;
use File::Basename qw(dirname);
use Getopt::Long;
use POSIX qw(strftime);

# Renames photos by the time they were taken: 2024-05-01_183205.jpg
GetOptions('dry-run|n' => \my $dry_run) or die "usage: $0 [-n] file ...\n";

my %seen;
for my $file (@ARGV) {
    unless (-f $file) { warn "$file: not a file\n"; next }
    my $stamp = strftime('%Y-%m-%d_%H%M%S', localtime((stat $file)[9]));
    my ($ext) = $file =~ /(\.[^.\/]+)$/;
    my $new = dirname($file) . "/$stamp" . ($seen{$stamp}++ ? "-$seen{$stamp}" : '') . lc($ext // '');

    printf "%-32s -> %s\n", $file, $new;
    next if $dry_run;
    rename $file, $new or warn "$file: $!\n";
}
