#include <errno.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include "../../include/cpu.h"
#include "../../include/power.h"
#include "../../include/ram.h"
#include "../../include/storage.h"
#include "../../include/vram.h"

#define ONCE_DELAY_MS 250
#define DEFAULT_INTERVAL_MS 1000

enum {
  SHOW_BATTERY = 1 << 0,
  SHOW_CPU_POWER = 1 << 1,
  SHOW_GPU_POWER = 1 << 2,
  SHOW_GPU_FAN = 1 << 3,
  SHOW_FAN = 1 << 4
};

static const struct {
  const char* name;
  unsigned flag;
} EXTRAS[] = {
  {"battery", SHOW_BATTERY},
  {"cpu-power", SHOW_CPU_POWER},
  {"gpu-power", SHOW_GPU_POWER},
  {"gpu-fan", SHOW_GPU_FAN},
  {"fan", SHOW_FAN},
};

static char outputBuffer[1024];

static unsigned parseExtras(const char* list) {
  unsigned flags = 0;
  char copy[256];
  snprintf(copy, sizeof(copy), "%s", list);

  for (char* token = strtok(copy, ", \t\r\n"); token; token = strtok(NULL, ", \t\r\n")) {
    if (strcmp(token, "all") == 0) return ~0u;
    if (strcmp(token, "none") == 0) return 0;
    for (size_t i = 0; i < sizeof(EXTRAS) / sizeof(EXTRAS[0]); i++)
      if (strcmp(token, EXTRAS[i].name) == 0) flags |= EXTRAS[i].flag;
  }

  return flags;
}

static unsigned loadExtras(void) {
  const char* fromEnv = getenv("TRAYSENSE_SHOW");
  if (fromEnv) return parseExtras(fromEnv);

  char path[512];
  const char* config = getenv("XDG_CONFIG_HOME");
  const char* home = getenv("HOME");
  int length;
  if (config && config[0] == '/') length = snprintf(path, sizeof(path), "%s/traysense/config", config);
  else if (home) length = snprintf(path, sizeof(path), "%s/.config/traysense/config", home);
  else return SHOW_BATTERY;
  if (length < 0 || (size_t)length >= sizeof(path)) return SHOW_BATTERY;

  FILE* file = fopen(path, "re");
  if (!file) return SHOW_BATTERY;

  unsigned flags = SHOW_BATTERY;
  char line[256];
  while (fgets(line, sizeof(line), file)) {
    char* value = line;
    while (*value == ' ' || *value == '\t') value++;
    if (strncmp(value, "show", 4) != 0) continue;
    value += 4;
    while (*value == ' ' || *value == '\t') value++;
    if (*value != '=') continue;
    flags = parseExtras(value + 1);
  }

  fclose(file);
  return flags;
}

static void printMetric(const char* name, double value) {
  if (value < 0.0) printf("%s: --\n", name);
  else printf("%s: %.2f%%\n", name, value);
}

static void printTemp(const char* name, double value) {
  if (value < 0.0) printf("%s: --\n", name);
  else printf("%s: %.1f°C\n", name, value);
}

static void printWatts(const char* name, double value) {
  if (value < 0.0) printf("%s: --\n", name);
  else printf("%s: %.1fW\n", name, value);
}

static void printRpm(const char* name, double value) {
  if (value < 0.0) printf("%s: --\n", name);
  else printf("%s: %.0f rpm\n", name, value);
}

static void printSample(cpu* cpuState, unsigned extras) {
  printMetric("CPU", getCpuUsage(cpuState));
  printTemp("CPU temp", getCpuTemp());
  if (extras & SHOW_CPU_POWER) printWatts("CPU power", getCpuPower());
  printMetric("RAM", getRamUsage());
  printMetric("Disk", getStorageUsage("/"));
  printMetric("VRAM", getVramUsage());
  printTemp("GPU temp", getVramTemp());
  printMetric("GPU usage", getGpuUsage());
  if (extras & SHOW_GPU_POWER) printWatts("GPU power", getGpuPower());
  if (extras & SHOW_GPU_FAN) {
    bool percent;
    double fan = getGpuFan(&percent);
    if (percent) printMetric("GPU fan", fan);
    else printRpm("GPU fan", fan);
  }
  if (extras & SHOW_FAN) printRpm("Fan", getSystemFan());
  printTemp("SSD temp", getStorageTemp());
  if (extras & SHOW_BATTERY) {
    battery state;
    if (getBattery(&state) == 0) {
      printMetric("Battery", state.percent);
      printWatts("Battery power", state.watts);
      printf("Battery status: %s\n", state.charging ? "charging" : "discharging");
    }
  }
  printf("\n");
}

static void sleepMs(long milliseconds) {
  struct timespec remaining = {milliseconds / 1000, (milliseconds % 1000) * 1000000L};

  while (nanosleep(&remaining, &remaining) != 0 && errno == EINTR) {
  }
}

int main(int argc, char** argv) {
  bool once = false;
  long interval = DEFAULT_INTERVAL_MS;

  for (int i = 1; i < argc; i++) {
    if (strcmp(argv[i], "--once") == 0) {
      once = true;
    } else if (strcmp(argv[i], "--interval") == 0 && i + 1 < argc) {
      interval = strtol(argv[++i], NULL, 10);
      if (interval < 250) interval = 250;
      if (interval > 60000) interval = 60000;
    }
  }

  setvbuf(stdout, outputBuffer, _IOFBF, sizeof(outputBuffer));

  unsigned extras = loadExtras();
  cpu* cpuState = init();
  if (!cpuState) return 1;
  if (extras & SHOW_CPU_POWER) startCpuPower();

  if (once) {
    sleepMs(ONCE_DELAY_MS);
    printSample(cpuState, extras);
    fflush(stdout);
    free(cpuState);
    return 0;
  }

  for (;;) {
    sleepMs(interval);
    printSample(cpuState, extras);
    if (fflush(stdout) != 0) break;
  }

  free(cpuState);
  return 0;
}
