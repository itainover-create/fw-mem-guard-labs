// The functions that the C library expects from an operating system.
// uart_send is yours. It sends the text and returns when it is done.
#include <errno.h>
#include <stddef.h>
#include <sys/stat.h>

void uart_send(const char *text, int length);

int _write(int file, char *text, int length) {
  (void)file;
  uart_send(text, length);
  return length;
}
int _read(int file, char *text, int length) {
  (void)file; (void)text; (void)length;
  return 0;
}
int _close(int file) { (void)file; return -1; }
int _lseek(int file, int offset, int from) {
  (void)file; (void)offset; (void)from;
  return 0;
}
int _fstat(int file, struct stat *info) {
  (void)file;
  info->st_mode = S_IFCHR;
  return 0;
}
int _isatty(int file) { (void)file; return 1; }
int _getpid(void) { return 1; }
int _kill(int pid, int signal) {
  (void)pid; (void)signal;
  errno = EINVAL;
  return -1;
}
void _exit(int status) { (void)status; for (;;) { } }

// Heap memory starts at `end`, after .bss. The last 1 KB of RAM
// stays free for the stack. Both symbols come from the linker script.
void *_sbrk(ptrdiff_t size) {
  extern char end[], _estack[];
  static char *top = end;
  char *old = top;
  if (size > _estack - top - 1024) {
    errno = ENOMEM;
    return (void *)-1;
  }
  top += size;
  return old;
}
