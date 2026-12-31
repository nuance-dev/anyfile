// Allocating and then clearing is one call, not two
@@
expression x, size, flags;
type T;
statement S;
@@

- x = (T)kmalloc(size, flags);
+ x = kzalloc(size, flags);
  if (x == NULL) S
- memset(x, 0, size);

@ depends on patch @
expression x, size, flags;
@@

- x = kmalloc(size, flags);
+ x = kzalloc(size, flags);
  if (!x) {
    ...
  }
- memset(x, 0, size);
