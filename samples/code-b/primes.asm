; Prints the primes below 100. nasm -felf64 primes.asm && ld primes.o
%define SYS_WRITE 1
%define SYS_EXIT  60
%define LIMIT     100

        global  _start

        section .bss
crossed resb    LIMIT

        section .data
digits  db      "00 "

        section .text
_start:
        mov     ebx, 2
next:
        cmp     byte [crossed + rbx], 0
        jne     .skip

        mov     ecx, ebx                ; cross out its multiples
.cross:
        add     ecx, ebx
        cmp     ecx, LIMIT
        jae     .print
        mov     byte [crossed + rcx], 1
        jmp     .cross

.print:
        mov     eax, ebx
        xor     edx, edx
        mov     ecx, 10
        div     ecx
        add     eax, "0"
        add     edx, "0"
        mov     [digits], al
        mov     [digits + 1], dl
        mov     eax, SYS_WRITE
        mov     edi, 1
        lea     rsi, [rel digits]
        mov     edx, 3
        syscall
.skip:
        inc     ebx
        cmp     ebx, LIMIT
        jb      next

        mov     eax, SYS_EXIT
        xor     edi, edi
        syscall
