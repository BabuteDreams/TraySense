import QtQuick
import QtQuick.Layouts
import org.kde.plasma.plasmoid
import org.kde.kirigami as Kirigami
import org.kde.plasma.plasma5support as Plasma5Support

PlasmoidItem {
    id: root

    property string displayText: "[cpu] -- --   [ram] --   [gpu] -- -- VRAM --   [ssd] --"

    property real cpuValue: -1
    property real cpuTempValue: -1
    property real ramValue: -1
    property real gpuValue: -1
    property real gpuTempValue: -1
    property real vramValue: -1
    property real ssdTempValue: -1
    property real cpuPowerValue: -1
    property real gpuPowerValue: -1
    property real gpuFanValue: -1
    property real batteryValue: -1
    property real batteryPowerValue: -1
    property bool hasCpuPower: false
    property bool hasGpuPower: false
    property bool hasGpuFan: false
    property bool hasBatteryPower: false
    property bool gpuFanPercent: false
    property bool batteryCharging: false

    readonly property bool darkTheme: {
        const background = Kirigami.Theme.backgroundColor;
        return (background.r * 0.299 + background.g * 0.587 + background.b * 0.114) < 0.5;
    }

    readonly property color foreground: Kirigami.Theme.textColor
    readonly property string command: "sh -c 'b=\"${TRAYSENSE_BIN:-}\"; [ -n \"$b\" ] || b=$(command -v TraySense) || b=\"$HOME/.local/bin/TraySense\"; exec \"$b\" --once'"

    preferredRepresentation: fullRepresentation
    toolTipMainText: displayText

    fullRepresentation: Row {
        spacing: 10
        Layout.preferredWidth: implicitWidth
        Layout.preferredHeight: implicitHeight

        Row {
            spacing: 3

            Badge {
                shape: "cpu"
                asset: root.cpuValue >= 0 ? "cpu-blue" : "cpu-gray"
                available: root.cpuValue >= 0
                value: Math.max(root.cpuValue, 0)
                accent: "#50BEFF"
            }

            Text {
                text: root.pct(root.cpuValue)
                color: root.foreground
                font.pixelSize: 12
            }

            Text {
                text: root.deg(root.cpuTempValue)
                color: root.tempColor(root.cpuTempValue, false)
                font.pixelSize: 12
            }

            Text {
                visible: root.hasCpuPower
                text: root.watts(root.cpuPowerValue)
                color: root.foreground
                font.pixelSize: 12
            }
        }

        Row {
            spacing: 3

            Badge {
                shape: "ram"
                asset: root.ramValue >= 0 ? "ram-purple" : "ram-gray"
                available: root.ramValue >= 0
                value: Math.max(root.ramValue, 0)
                accent: "#B991FF"
            }

            Text {
                text: root.pct(root.ramValue)
                color: root.foreground
                font.pixelSize: 12
            }
        }

        Row {
            spacing: 3

            Badge {
                shape: "gpu"
                asset: root.gpuValue >= 0 ? "gpu-green" : "gpu-gray"
                available: root.gpuValue >= 0
                value: Math.max(root.gpuValue, 0)
                accent: "#76D75A"
            }

            Text {
                text: root.pct(root.gpuValue)
                color: root.foreground
                font.pixelSize: 12
            }

            Text {
                text: root.deg(root.gpuTempValue)
                color: root.tempColor(root.gpuTempValue, false)
                font.pixelSize: 12
            }

            Text {
                visible: root.hasGpuPower
                text: root.watts(root.gpuPowerValue)
                color: root.foreground
                font.pixelSize: 12
            }

            Text {
                text: "VRAM"
                color: root.foreground
                opacity: 0.6
                font.pixelSize: 12
            }

            Text {
                text: root.pct(root.vramValue)
                color: root.vramValue >= 0 ? "#76D75A" : root.foreground
                font.pixelSize: 12
            }

            Text {
                visible: root.hasGpuFan
                text: "Fan"
                color: root.foreground
                opacity: 0.6
                font.pixelSize: 12
            }

            Text {
                visible: root.hasGpuFan
                text: root.gpuFanValue < 0 ? "--" : root.gpuFanPercent ? root.pct(root.gpuFanValue) : Math.round(root.gpuFanValue) + " rpm"
                color: root.foreground
                font.pixelSize: 12
            }
        }

        Row {
            spacing: 3

            Badge {
                shape: "disk"
                asset: root.ssdTempValue >= 0 ? "disk-hot-" + root.heatIndex(root.ssdTempValue) : "disk-gray"
                available: root.ssdTempValue >= 0
                fill: false
                value: 0
                accent: "#8C8C8C"
            }

            Text {
                text: root.deg(root.ssdTempValue)
                color: root.tempColor(root.ssdTempValue, true)
                font.pixelSize: 12
            }
        }

        Row {
            spacing: 3
            visible: root.batteryValue >= 0

            Image {
                width: 24
                height: 24
                source: Qt.resolvedUrl("../icons/" + root.batteryAsset() + ".svg")
                sourceSize.width: 24
                sourceSize.height: 24
                fillMode: Image.PreserveAspectFit
            }

            Text {
                text: root.pct(root.batteryValue)
                color: !root.batteryCharging && root.batteryValue <= 15 ? (root.darkTheme ? "#ff4b41" : "#c81919") : root.foreground
                font.pixelSize: 12
            }

            Text {
                visible: root.hasBatteryPower && root.batteryPowerValue >= 0
                text: (root.batteryCharging ? "+" : "\u2212") + root.watts(root.batteryPowerValue)
                color: root.foreground
                font.pixelSize: 12
            }
        }
    }

    Plasma5Support.DataSource {
        id: executable
        engine: "executable"
        connectedSources: []

        onNewData: (source, data) => {
            const output = data["stdout"] || "";
            executable.disconnectSource(source);
            if (output.length > 0)
                root.applyOutput(output);
        }
    }

    Timer {
        id: pollTimer
        interval: 1000
        running: true
        repeat: true
        triggeredOnStart: true
        onTriggered: executable.connectSource(root.command)
    }

    function findValue(output, key) {
        const prefix = key + ": ";
        const lines = output.split("\n");

        for (let i = 0; i < lines.length; i++) {
            if (lines[i].indexOf(prefix) !== 0)
                continue;

            const value = parseFloat(lines[i].substring(prefix.length));
            return isNaN(value) ? -1 : value;
        }

        return -1;
    }

    function hasKey(output, key) {
        return output.split("\n").some(line => line.indexOf(key + ": ") === 0);
    }

    function findText(output, key) {
        const prefix = key + ": ";
        const lines = output.split("\n");
        for (let i = 0; i < lines.length; i++)
            if (lines[i].indexOf(prefix) === 0)
                return lines[i].substring(prefix.length).trim();
        return "";
    }

    function watts(value) {
        if (value < 0)
            return "--";
        return (value < 10 ? value.toFixed(1) : Math.round(value)) + "W";
    }

    function batteryAsset() {
        if (batteryValue < 0)
            return "bat-gray";
        if (!batteryCharging && batteryValue <= 15)
            return "bat-low";
        const bars = Math.min(4, Math.max(0, Math.round(batteryValue / 25)));
        return (batteryCharging ? "bat-charging-" : "bat-") + bars;
    }

    function pct(value) {
        return value < 0 ? "--" : Math.round(value) + "%";
    }

    function deg(value) {
        return value < 0 ? "--" : Math.round(value) + "°";
    }

    function tempColor(value, ssd) {
        if (value < 0)
            return foreground;

        const hot = ssd ? 65 : 80;
        const critical = ssd ? 75 : 90;

        if (value >= critical)
            return darkTheme ? "#ff4b41" : "#c81919";
        if (value >= hot)
            return darkTheme ? "#ffaa37" : "#c35f00";

        return foreground;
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

    function formatLabel() {
        return "[cpu] " + pct(cpuValue) + " " + deg(cpuTempValue) +
               "   [ram] " + pct(ramValue) +
               "   [gpu] " + pct(gpuValue) + " " + deg(gpuTempValue) + " VRAM " + pct(vramValue) +
               "   [ssd] " + deg(ssdTempValue);
    }

    function applyOutput(output) {
        cpuValue = findValue(output, "CPU");
        cpuTempValue = findValue(output, "CPU temp");
        ramValue = findValue(output, "RAM");
        gpuValue = findValue(output, "GPU usage");
        gpuTempValue = findValue(output, "GPU temp");
        vramValue = findValue(output, "VRAM");
        ssdTempValue = findValue(output, "SSD temp");
        hasCpuPower = hasKey(output, "CPU power");
        cpuPowerValue = findValue(output, "CPU power");
        hasGpuPower = hasKey(output, "GPU power");
        gpuPowerValue = findValue(output, "GPU power");
        hasGpuFan = hasKey(output, "GPU fan");
        gpuFanValue = findValue(output, "GPU fan");
        gpuFanPercent = findText(output, "GPU fan").endsWith("%");
        batteryValue = hasKey(output, "Battery") ? findValue(output, "Battery") : -1;
        hasBatteryPower = hasKey(output, "Battery power");
        batteryPowerValue = findValue(output, "Battery power");
        batteryCharging = findText(output, "Battery status") === "charging";

        displayText = formatLabel();
    }
}
