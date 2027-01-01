// Takes the place of the function that prints the message of a failed assert(), also for the assert() calls inside the C library.
void __assert_func(const char *file, int line, const char *function, const char *text) {
  (void)file; (void)line; (void)function; (void)text;
  for (;;) { }
}
