#include <stddef.h>
#include <stdint.h>
#include <errno.h>
#include <sys/stat.h>

char captured_text[256];
unsigned captured_length;
extern char __heap_start[], __heap_limit[];

void *_sbrk(ptrdiff_t increment) {
    static char *next;
    if (!next) next=__heap_start;
    if (increment < 0 || (uintptr_t)increment > (uintptr_t)__heap_limit-(uintptr_t)next) {
        errno=ENOMEM;
        return (void *)-1;
    }
    char *previous=next;
    next+=increment;
    return previous;
}

int _write(int fd, const char *data, int count) {
    if ((fd != 1 && fd != 2) || count<0 || (unsigned)count>sizeof(captured_text)-captured_length) {
        errno=EIO;
        return -1;
    }
    for (int i=0;i<count;++i) captured_text[captured_length++]=data[i];
    return count;
}
int _fstat(int fd, struct stat *st) { (void)fd; st->st_mode=S_IFCHR; return 0; }
int _isatty(int fd) { return fd==1 || fd==2; }
int _close(int fd) { (void)fd; errno=EBADF; return -1; }
int _lseek(int fd,int pos,int whence) { (void)fd; (void)pos; (void)whence; errno=ESPIPE; return -1; }
int _read(int fd,char *data,int n) { (void)fd; (void)data; (void)n; return 0; }
int _getpid(void) { return 1; }
int _kill(int pid,int sig) { (void)pid; (void)sig; errno=EINVAL; return -1; }
__attribute__((noreturn)) void _exit(int code) { (void)code; for (;;) {} }
