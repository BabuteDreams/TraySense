#pragma once

#include <stdbool.h>

typedef struct battery {
  double percent;
  double watts;
  bool charging;
} battery;

int getBattery(battery* state);

void startCpuPower(void);

double getCpuPower(void);

double getSystemFan(void);
