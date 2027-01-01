// 229,000 bytes of constants and 20,000 bytes of starting values, for an Arduino MKR Zero.
// The chip has 262,144 bytes of Flash. The bootloader takes the first 8,192, which leaves 253,952.
// Do not upload this sketch. It only shows what the build reports.
const uint8_t pictures[229000] = {1};
uint8_t levels[20000] = {1};

void setup() { Serial.begin(9600); }

void loop() {
  levels[millis() % sizeof levels]++;
  Serial.println(pictures[millis() % sizeof pictures] + levels[micros() % sizeof levels]);
}
