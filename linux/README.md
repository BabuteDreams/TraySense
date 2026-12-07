# TraySense for Linux

The Linux version of TraySense, for KDE Plasma 6, GNOME 45+ and XFCE. Ported by [m0uz00](https://github.com/m0uz00).

```
[cpu] 12% 54°   [ram] 61%   [gpu] 4% 44° VRAM 6%   [ssd] 38°   [bat] 87%
```

There's a small C program that reads the sensors and a panel widget for each desktop that shows them. No dependencies, the program is about 40 KB.

## Install

Grab `TraySense-linux-x86_64.tar.gz` from [releases](https://github.com/DMTWEAKS/traysense/releases), extract it and run:

```
sh install.sh
```

It puts `TraySense` in `~/.local/bin` and installs the widget for your desktop. If it can't tell which desktop you're on, run `sh install.sh kde`, `gnome` or `xfce`.

Then:

- **KDE:** right click the panel > Add Widgets > TraySense
- **GNOME:** log out and back in, then `gnome-extensions enable traysense@m0uz00.github.io`
- **XFCE:** add a Generic Monitor to the panel, set the command the installer printed, period 1 second, label off

To build it yourself instead: `make release`, then `sh install.sh`.

## Extras

Battery shows by default on laptops. The rest is off, turn things on in `~/.config/traysense/config`:

```
show = battery, cpu-power, gpu-power, gpu-fan, fan
```

Use `show = all` for everything or `show = none` to hide battery too. `TRAYSENSE_SHOW` does the same thing as an environment variable.

- `cpu-power` reads RAPL. Most distros only let root read it, so it shows `--` unless you allow it (for example a udev rule that makes `/sys/class/powercap/intel-rapl:0/energy_uj` readable)
- `gpu-power` and `gpu-fan` work on NVIDIA (through NVML) and AMD (amdgpu)
- `fan` is the fastest fan your motherboard or laptop reports

## Where the numbers come from

| Reading | Source |
|---|---|
| CPU usage | `/proc/stat` |
| CPU temp | hwmon `k10temp` (Tdie when there is one), `zenpower`, `coretemp` (package) |
| RAM | `/proc/meminfo`, MemTotal vs MemAvailable |
| GPU usage, temp, VRAM | NVML on NVIDIA, sysfs on AMD and Intel |
| SSD temp | hwmon `nvme` or `drivetemp` |
| Battery | `/sys/class/power_supply` |

NVML is loaded with `dlopen`, so nothing NVIDIA is needed to build it. Intel iGPUs have no VRAM and usually no usage counter, those show `--`.

## Running the program on its own

```
TraySense                   # prints a sample every second
TraySense --interval 2000   # every 2 seconds
TraySense --once            # one sample, then exit
```

Every line is `name: value` and samples are separated by a blank line, so it's easy to use in scripts. The GNOME extension keeps one copy running and reads it, KDE and XFCE run `--once` each second.

If `TraySense` isn't on your PATH, set `TRAYSENSE_BIN` to its full path.

## License

AGPL-3.0 like the rest of TraySense, see [LICENSE](../LICENSE).
