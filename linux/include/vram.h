#pragma once

#include <stdbool.h>

double getVramUsage();

double getVramTemp();

double getGpuUsage();

double getGpuPower();

double getGpuFan(bool* percent);
