#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include "../../include/power.h"

#define PATH_SIZE 512

static ssize_t readFile(const char* path, char* buffer, size_t size) {
  int fd = open(path, O_RDONLY | O_CLOEXEC);
  if (fd < 0) return -1;

  ssize_t length;
  do {
    length = read(fd, buffer, size - 1);
  } while (length < 0 && errno == EINTR);

  close(fd);
  if (length <= 0) return -1;

  buffer[length] = '\0';
  char* newline = memchr(buffer, '\n', (size_t)length);
  if (newline) *newline = '\0';
  return length;
}

static int readLong(const char* path, long long* value) {
  char buffer[64];
  if (readFile(path, buffer, sizeof(buffer)) < 0) return -1;

  char* end;
  errno = 0;
  long long result = strtoll(buffer, &end, 10);
  if (errno != 0 || end == buffer) return -1;

  *value = result;
  return 0;
}

static int readAt(const char* directory, const char* name, char* buffer, size_t size) {
  char path[PATH_SIZE];
  int length = snprintf(path, sizeof(path), "%s/%s", directory, name);
  if (length < 0 || (size_t)length >= sizeof(path)) return -1;
  return readFile(path, buffer, size) < 0 ? -1 : 0;
}

static int readLongAt(const char* directory, const char* name, long long* value) {
  char path[PATH_SIZE];
  int length = snprintf(path, sizeof(path), "%s/%s", directory, name);
  if (length < 0 || (size_t)length >= sizeof(path)) return -1;
  return readLong(path, value);
}

static double monotonicSeconds(void) {
  struct timespec now;
  clock_gettime(CLOCK_MONOTONIC, &now);
  return (double)now.tv_sec + (double)now.tv_nsec / 1e9;
}

static bool findBattery(char* out, size_t size) {
  DIR* directory = opendir("/sys/class/power_supply");
  if (!directory) return false;

  struct dirent* entry;
  bool found = false;

  while (!found && (entry = readdir(directory)) != NULL) {
    if (entry->d_name[0] == '.') continue;

    char path[PATH_SIZE];
    int length = snprintf(path, sizeof(path), "/sys/class/power_supply/%s", entry->d_name);
    if (length < 0 || (size_t)length >= sizeof(path)) continue;

    char text[32];
    if (readAt(path, "type", text, sizeof(text)) != 0 || strcmp(text, "Battery") != 0) continue;
    if (readAt(path, "scope", text, sizeof(text)) == 0 && strcmp(text, "Device") == 0) continue;

    long long capacity;
    if (readLongAt(path, "capacity", &capacity) != 0) continue;
    if ((size_t)length >= size) continue;

    memcpy(out, path, (size_t)length + 1);
    found = true;
  }

  closedir(directory);
  return found;
}

int getBattery(battery* state) {
  static char path[PATH_SIZE];
  static bool scanned = false;
  static bool present = false;

  state->percent = -1.0;
  state->watts = -1.0;
  state->charging = false;

  if (!scanned) {
    present = findBattery(path, sizeof(path));
    scanned = true;
  }
  if (!present) return -1;

  long long capacity;
  if (readLongAt(path, "capacity", &capacity) != 0 || capacity < 0 || capacity > 100) {
    scanned = false;
    return -1;
  }
  state->percent = (double)capacity;

  char status[32];
  if (readAt(path, "status", status, sizeof(status)) == 0)
    state->charging = strcmp(status, "Charging") == 0 || strcmp(status, "Full") == 0;

  long long power;
  long long current;
  long long voltage;
  if (readLongAt(path, "power_now", &power) == 0) {
    state->watts = (double)(power < 0 ? -power : power) / 1e6;
  } else if (readLongAt(path, "current_now", &current) == 0 &&
             readLongAt(path, "voltage_now", &voltage) == 0) {
    if (current < 0) current = -current;
    state->watts = (double)current * (double)voltage / 1e12;
  }

  if (state->watts > 500.0) state->watts = -1.0;
  return 0;
}

typedef struct {
  long long energy;
  double time;
  bool valid;
} raplSample;

static const char* const RAPL_PATH = "/sys/class/powercap/intel-rapl:0";
static raplSample lastRapl;

static int readRapl(raplSample* sample) {
  if (readLongAt(RAPL_PATH, "energy_uj", &sample->energy) != 0) return -1;
  sample->time = monotonicSeconds();
  sample->valid = true;
  return 0;
}

void startCpuPower(void) {
  if (readRapl(&lastRapl) != 0) lastRapl.valid = false;
}

double getCpuPower(void) {
  raplSample now;
  if (!lastRapl.valid || readRapl(&now) != 0) return -1.0;

  long long delta = now.energy - lastRapl.energy;
  if (delta < 0) {
    long long range;
    if (readLongAt(RAPL_PATH, "max_energy_range_uj", &range) != 0 || range <= 0) {
      lastRapl = now;
      return -1.0;
    }
    delta += range;
  }

  double seconds = now.time - lastRapl.time;
  lastRapl = now;
  if (seconds <= 0.0) return -1.0;

  double watts = (double)delta / 1e6 / seconds;
  return watts >= 0.0 && watts < 1000.0 ? watts : -1.0;
}

static bool isGpuDriver(const char* name) {
  return strcmp(name, "amdgpu") == 0 || strcmp(name, "radeon") == 0 ||
         strcmp(name, "nouveau") == 0 || strcmp(name, "i915") == 0 || strcmp(name, "xe") == 0;
}

double getSystemFan(void) {
  DIR* directory = opendir("/sys/class/hwmon");
  if (!directory) return -1.0;

  long long best = -1;
  struct dirent* entry;

  while ((entry = readdir(directory)) != NULL) {
    if (entry->d_name[0] == '.') continue;

    char path[PATH_SIZE];
    int length = snprintf(path, sizeof(path), "/sys/class/hwmon/%s", entry->d_name);
    if (length < 0 || (size_t)length >= sizeof(path)) continue;

    char name[64];
    if (readAt(path, "name", name, sizeof(name)) != 0 || isGpuDriver(name)) continue;

    for (int channel = 1; channel <= 8; channel++) {
      char file[32];
      long long rpm;
      snprintf(file, sizeof(file), "fan%d_input", channel);
      if (readLongAt(path, file, &rpm) != 0) continue;
      if (rpm > best && rpm < 30000) best = rpm;
    }
  }

  closedir(directory);
  return best < 0 ? -1.0 : (double)best;
}
