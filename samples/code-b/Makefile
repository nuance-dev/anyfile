# Builds the program, its tests and its manual
CC      ?= cc
CFLAGS  += -std=c17 -Wall -Wextra -O2 -MMD -MP
LDLIBS  += -lm
PREFIX  ?= /usr/local

SRC   := $(wildcard src/*.c)
OBJ   := $(SRC:src/%.c=build/%.o)
TESTS := $(patsubst tests/%.c,build/test-%,$(wildcard tests/*.c))

.PHONY: all test install clean help
all: build/orrery  ## Build the program

build/orrery: $(OBJ)
	$(CC) $(LDFLAGS) $^ $(LDLIBS) -o $@

build/%.o: src/%.c | build
	$(CC) $(CPPFLAGS) $(CFLAGS) -c $< -o $@

build/test-%: tests/%.c $(filter-out build/main.o,$(OBJ))
	$(CC) $(CFLAGS) -Isrc $^ $(LDLIBS) -o $@

build:
	@mkdir -p $@

test: $(TESTS)  ## Run every test
	@for t in $^; do printf '%-28s' $$t; ./$$t && echo ok || exit 1; done

install: all  ## Copy the program into place
	install -Dm755 build/orrery $(DESTDIR)$(PREFIX)/bin/orrery

clean:  ## Remove what was built
	$(RM) -r build

help:  ## Show this list
	@awk -F':.*## ' '/^[a-z]+:.*## /{printf "%-10s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

-include $(OBJ:.o=.d)
