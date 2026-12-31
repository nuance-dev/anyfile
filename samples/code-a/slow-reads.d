#!/usr/sbin/dtrace -s
#pragma D option quiet

/* Which programs wait longest for the disk? */

dtrace:::BEGIN
{
	printf("Watching... Ctrl-C to stop.\n");
}

syscall::read:entry
{
	self->start = timestamp;
}

syscall::read:return
/self->start/
{
	@slow[execname] = quantize(timestamp - self->start);
	@total[execname] = sum((timestamp - self->start) / 1000);
	self->start = 0;
}

tick-10s
{
	trunc(@total, 5);
	printa("%-20s %@d us\n", @total);
	clear(@total);
}
