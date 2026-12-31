/* Counts the cups in the kitchen and rings the bell. */
cups 12;
bell '*a';

drink(who, n) {
	extrn cups, putchar;
	auto i;

	i = 0;
	while (i < n) {
		if (cups == 0) {
			putchar('?*n');
			return(i);
		}
		cups =- 1;
		putchar(who);
		i++;
	}
	putchar('*n');
	return(i);
}

main() {
	extrn cups, bell, putchar;
	auto total;

	total = 0;
	total =+ drink('A', 3);
	total =+ drink('B', 5);
	total =+ drink('C', 6);
	if (total > 10)
		putchar(bell);
}
