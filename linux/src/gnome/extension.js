import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const POLL_INTERVAL_MS = 1000;
const RESTART_DELAY_S = 5;
const BADGE_SIZE = 22;

const GEOMETRY = {
    cpu: {x: 2.3, y: 2.3, width: 11.4, height: 11.4},
    gpu: {x: 2.85, y: 1.6, width: 12.1, height: 10.8},
    ram: {x: 1.1, y: 1.6, width: 13.8, height: 10.8},
    disk: {x: 2.2, y: 4.5, width: 11.6, height: 7.0},
};

function findValue(output, key) {
    const prefix = key + ': ';
    const lines = output.split('\n');

    for (let i = 0; i < lines.length; i++) {
        if (!lines[i].startsWith(prefix))
            continue;

        const value = parseFloat(lines[i].substring(prefix.length));
        return Number.isFinite(value) ? value : -1;
    }

    return -1;
}

function findBinary() {
    const fromEnv = GLib.getenv('TRAYSENSE_BIN');
    if (fromEnv)
        return fromEnv;

    const inPath = GLib.find_program_in_path('TraySense');
    if (inPath)
        return inPath;

    const local = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'TraySense']);
    return GLib.file_test(local, GLib.FileTest.IS_EXECUTABLE) ? local : 'TraySense';
}

function hasKey(output, key) {
    return output.split('\n').some(line => line.startsWith(key + ': '));
}

function findText(output, key) {
    const prefix = key + ': ';
    const line = output.split('\n').find(entry => entry.startsWith(prefix));
    return line ? line.substring(prefix.length).trim() : '';
}

function watts(value) {
    if (value < 0)
        return '--';
    return (value < 10 ? value.toFixed(1) : Math.round(value)) + 'W';
}

function batteryAsset(level, charging) {
    if (level < 0)
        return 'bat-gray';
    if (!charging && level <= 15)
        return 'bat-low';
    const bars = Math.min(4, Math.max(0, Math.round(level / 25)));
    return (charging ? 'bat-charging-' : 'bat-') + bars;
}

function percent(value) {
    return value < 0 ? '--' : Math.round(value) + '%';
}

function degrees(value) {
    return value < 0 ? '--' : Math.round(value) + '°';
}

function rgba(tint, alpha) {
    const red = parseInt(tint.substring(1, 3), 16);
    const green = parseInt(tint.substring(3, 5), 16);
    const blue = parseInt(tint.substring(5, 7), 16);
    return 'rgba(' + red + ',' + green + ',' + blue + ',' + alpha + ')';
}

function heatIndex(temperature) {
    if (temperature < 55)
        return 0;
    if (temperature < 70)
        return 1;
    if (temperature < 80)
        return 2;
    if (temperature < 90)
        return 3;
    return 4;
}

function tempColor(value, ssd) {
    if (value < 0)
        return null;

    const hot = ssd ? 65 : 80;
    const critical = ssd ? 75 : 90;

    if (value >= critical)
        return '#ff4b41';
    if (value >= hot)
        return '#ffaa37';

    return null;
}

class Badge {
    constructor(shape, iconProvider) {
        this.shape = shape;
        this.iconProvider = iconProvider;
        this.iconKey = '';

        this.actor = new St.Widget({
            width: BADGE_SIZE,
            height: BADGE_SIZE,
        });

        this.fill = new St.Widget({
            style: 'border-radius: 1px;',
        });
        this.actor.add_child(this.fill);

        this.icon = new St.Icon({
            icon_size: BADGE_SIZE,
        });
        this.icon.set_position(0, 0);
        this.icon.set_size(BADGE_SIZE, BADGE_SIZE);
        this.actor.add_child(this.icon);
    }

    update(available, asset, accent, fill, value) {
        const geometry = GEOMETRY[this.shape];
        const scale = BADGE_SIZE / 16;

        if (fill && available && value > 0) {
            const fraction = Math.min(value, 100) / 100;
            const height = geometry.height * scale * fraction;

            this.fill.set_position(
                geometry.x * scale,
                (geometry.y + geometry.height) * scale - height);
            this.fill.set_size(geometry.width * scale, height);
            this.fill.set_style('background-color: ' + rgba(accent, 0.42) +
                '; border-radius: 1px;');
            this.fill.show();
        } else {
            this.fill.hide();
        }

        if (asset !== this.iconKey) {
            this.icon.gicon = this.iconProvider(asset);
            this.iconKey = asset;
        }
    }
}

const TraySenseIndicator = GObject.registerClass(
class TraySenseIndicator extends PanelMenu.Button {
    _init(extensionPath) {
        super._init(0.0, 'TraySense', false);

        this._destroyed = false;
        this._process = null;
        this._stream = null;
        this._block = '';
        this._restartId = 0;
        this._svgDir = GLib.build_filenamev([extensionPath, 'icons']);
        this._iconCache = new Map();

        this._box = new St.BoxLayout({
            style: 'spacing: 10px;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.add_child(this._box);

        this._cpuBadge = new Badge('cpu', asset => this._iconProvider(asset));
        this._ramBadge = new Badge('ram', asset => this._iconProvider(asset));
        this._gpuBadge = new Badge('gpu', asset => this._iconProvider(asset));
        this._ssdBadge = new Badge('disk', asset => this._iconProvider(asset));

        this._cpuPct = this._makeLabel();
        this._cpuTemp = this._makeLabel();
        this._ramPct = this._makeLabel();
        this._gpuPct = this._makeLabel();
        this._gpuTemp = this._makeLabel();
        this._vramName = this._makeLabel();
        this._vramPct = this._makeLabel();
        this._ssdTemp = this._makeLabel();
        this._cpuPower = this._makeLabel();
        this._gpuPower = this._makeLabel();
        this._fanName = this._makeLabel();
        this._gpuFan = this._makeLabel();
        this._batPct = this._makeLabel();
        this._batPower = this._makeLabel();
        this._batIcon = new St.Icon({icon_size: BADGE_SIZE});
        this._vramName.text = 'VRAM';
        this._fanName.text = 'Fan';

        this._box.add_child(this._makeGroup([this._cpuBadge.actor, this._cpuPct, this._cpuTemp, this._cpuPower]));
        this._box.add_child(this._makeGroup([this._ramBadge.actor, this._ramPct]));
        this._box.add_child(this._makeGroup([
            this._gpuBadge.actor,
            this._gpuPct,
            this._gpuTemp,
            this._gpuPower,
            this._vramName,
            this._vramPct,
            this._fanName,
            this._gpuFan,
        ]));
        this._box.add_child(this._makeGroup([this._ssdBadge.actor, this._ssdTemp]));
        this._batGroup = this._makeGroup([this._batIcon, this._batPct, this._batPower]);
        this._box.add_child(this._batGroup);

        for (const actor of [this._cpuPower, this._gpuPower, this._fanName, this._gpuFan, this._batGroup])
            actor.hide();

        this._start();
    }

    _makeLabel() {
        return new St.Label({
            y_align: Clutter.ActorAlign.CENTER,
            style: 'font-size: 12px;',
        });
    }

    _makeGroup(children) {
        const group = new St.BoxLayout({
            style: 'spacing: 3px;',
            y_align: Clutter.ActorAlign.CENTER,
        });

        for (const child of children)
            group.add_child(child);

        return group;
    }

    _setLabel(label, text, textColor = null, opacity = 1.0) {
        label.text = text;
        label.set_style('font-size: 12px;' +
            (textColor ? ' color: ' + textColor + ';' : ''));
        label.opacity = Math.round(opacity * 255);
    }

    _iconProvider(asset) {
        let icon = this._iconCache.get(asset);

        if (icon)
            return icon;

        try {
            const path = GLib.build_filenamev([this._svgDir, asset + '.svg']);
            const [, contents] = GLib.file_get_contents(path);
            icon = Gio.BytesIcon.new(GLib.Bytes.new(contents));
            this._iconCache.set(asset, icon);
        } catch (error) {
            return null;
        }

        return icon;
    }


    _start() {
        this._restartId = 0;

        if (this._destroyed)
            return GLib.SOURCE_REMOVE;

        const binary = findBinary();

        try {
            this._process = Gio.Subprocess.new(
                [binary, '--interval', String(POLL_INTERVAL_MS)],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        } catch (error) {
            this._process = null;
            this._scheduleRestart();
            return GLib.SOURCE_REMOVE;
        }

        this._block = '';
        this._stream = new Gio.DataInputStream({
            base_stream: this._process.get_stdout_pipe(),
            close_base_stream: true,
        });
        this._readLine(this._stream);
        return GLib.SOURCE_REMOVE;
    }

    _readLine(stream) {
        stream.read_line_async(GLib.PRIORITY_LOW, null, (source, result) => {
            let line = null;

            try {
                [line] = source.read_line_finish_utf8(result);
            } catch (error) {
                line = null;
            }

            if (this._destroyed || source !== this._stream)
                return;

            if (line === null) {
                this._stop();
                this._scheduleRestart();
                return;
            }

            if (line.length === 0) {
                if (this._block.length > 0)
                    this._apply(this._block);
                this._block = '';
            } else if (this._block.length < 4096) {
                this._block += line + '\n';
            }

            this._readLine(source);
        });
    }

    _scheduleRestart() {
        if (this._destroyed || this._restartId)
            return;

        this._restartId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, RESTART_DELAY_S, () => this._start());
    }

    _stop() {
        if (this._stream) {
            this._stream.close_async(GLib.PRIORITY_LOW, null, null);
            this._stream = null;
        }

        if (this._process) {
            this._process.force_exit();
            this._process = null;
        }
    }

    _apply(output) {
        const cpu = findValue(output, 'CPU');
        const cpuTemp = findValue(output, 'CPU temp');
        const ram = findValue(output, 'RAM');
        const gpu = findValue(output, 'GPU usage');
        const gpuTemp = findValue(output, 'GPU temp');
        const vram = findValue(output, 'VRAM');
        const ssdTemp = findValue(output, 'SSD temp');

        this._cpuBadge.update(cpu >= 0, cpu >= 0 ? 'cpu-blue' : 'cpu-gray',
            '#50BEFF', true, Math.max(cpu, 0));
        this._ramBadge.update(ram >= 0, ram >= 0 ? 'ram-purple' : 'ram-gray',
            '#B991FF', true, Math.max(ram, 0));
        this._gpuBadge.update(gpu >= 0, gpu >= 0 ? 'gpu-green' : 'gpu-gray',
            '#76D75A', true, Math.max(gpu, 0));
        this._ssdBadge.update(ssdTemp >= 0,
            ssdTemp >= 0 ? 'disk-hot-' + heatIndex(ssdTemp) : 'disk-gray',
            '#8C8C8C', false, 0);

        this._setLabel(this._cpuPct, percent(cpu));
        this._setLabel(this._cpuTemp, degrees(cpuTemp), tempColor(cpuTemp, false));
        this._setLabel(this._ramPct, percent(ram));
        this._setLabel(this._gpuPct, percent(gpu));
        this._setLabel(this._gpuTemp, degrees(gpuTemp), tempColor(gpuTemp, false));
        this._setLabel(this._vramName, 'VRAM', null, 0.6);
        this._setLabel(this._vramPct, percent(vram),
            vram >= 0 ? '#76D75A' : null);
        this._setLabel(this._ssdTemp, degrees(ssdTemp), tempColor(ssdTemp, true));

        this._showOptional(this._cpuPower, output, 'CPU power', value => watts(value));
        this._showOptional(this._gpuPower, output, 'GPU power', value => watts(value));

        if (hasKey(output, 'GPU fan')) {
            const text = findText(output, 'GPU fan');
            const value = findValue(output, 'GPU fan');
            this._setLabel(this._fanName, 'Fan', null, 0.6);
            this._setLabel(this._gpuFan, value < 0 ? '--' :
                text.endsWith('%') ? percent(value) : Math.round(value) + ' rpm');
            this._fanName.show();
            this._gpuFan.show();
        } else {
            this._fanName.hide();
            this._gpuFan.hide();
        }

        const battery = findValue(output, 'Battery');
        if (hasKey(output, 'Battery') && battery >= 0) {
            const charging = findText(output, 'Battery status') === 'charging';
            const power = findValue(output, 'Battery power');
            this._batIcon.gicon = this._iconProvider(batteryAsset(battery, charging));
            this._setLabel(this._batPct, percent(battery),
                !charging && battery <= 15 ? '#ff4b41' : null);
            if (hasKey(output, 'Battery power') && power >= 0) {
                this._setLabel(this._batPower, (charging ? '+' : '\u2212') + watts(power));
                this._batPower.show();
            } else {
                this._batPower.hide();
            }
            this._batGroup.show();
        } else {
            this._batGroup.hide();
        }
    }

    _showOptional(label, output, key, format) {
        if (!hasKey(output, key)) {
            label.hide();
            return;
        }

        this._setLabel(label, format(findValue(output, key)));
        label.show();
    }

    destroy() {
        this._destroyed = true;

        if (this._restartId) {
            GLib.source_remove(this._restartId);
            this._restartId = 0;
        }

        this._stop();

        super.destroy();
    }
});

export default class TraySenseExtension extends Extension {
    enable() {
        this._indicator = new TraySenseIndicator(this.path);
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    disable() {
        this._indicator.destroy();
        this._indicator = null;
    }
}
