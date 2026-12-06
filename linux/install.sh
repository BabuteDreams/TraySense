#!/bin/sh
set -eu

here=$(cd "$(dirname "$0")" && pwd)
bin_dir="$HOME/.local/bin"
data_dir="${XDG_DATA_HOME:-$HOME/.local/share}"
uuid="traysense@m0uz00.github.io"

if [ -x "$here/TraySense" ]; then
    binary="$here/TraySense"
elif [ -x "$here/build/TraySense" ]; then
    binary="$here/build/TraySense"
else
    make -C "$here" release
    binary="$here/build/TraySense"
fi

mkdir -p "$bin_dir"
install -m 755 "$binary" "$bin_dir/TraySense"
echo "Installed $bin_dir/TraySense"

desktop=$(printf '%s' "${XDG_CURRENT_DESKTOP:-}" | tr '[:upper:]' '[:lower:]')
target="${1:-$desktop}"

case "$target" in
    *kde*|*plasma*)
        if kpackagetool6 --type Plasma/Applet --show org.m0uz00.traysense >/dev/null 2>&1; then
            kpackagetool6 --type Plasma/Applet --upgrade "$here/src/kde"
        else
            kpackagetool6 --type Plasma/Applet --install "$here/src/kde"
        fi
        echo "Right click your panel, Add Widgets, then add TraySense."
        ;;
    *gnome*|*ubuntu*)
        dest="$data_dir/gnome-shell/extensions/$uuid"
        rm -rf "$dest"
        mkdir -p "$dest"
        cp -r "$here/src/gnome/." "$dest/"
        echo "Log out and back in, then run: gnome-extensions enable $uuid"
        ;;
    *xfce*)
        dest="$data_dir/traysense/xfce"
        rm -rf "$dest"
        mkdir -p "$dest"
        cp -r "$here/src/xfce/." "$dest/"
        echo "Add a Generic Monitor to your panel with this command (period 1 second, label off):"
        echo "    python3 $dest/traysense-genmon.py"
        ;;
    *)
        echo "Couldn't tell which desktop you're on. Run again with kde, gnome or xfce, for example:"
        echo "    sh install.sh gnome"
        ;;
esac
