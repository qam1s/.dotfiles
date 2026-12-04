#!/usr/bin/env bash

vol=$(wpctl get-volume @DEFAULT_AUDIO_SINK@ 2>/dev/null)

if grep -q MUTED <<<"$vol"; then
    printf '<span foreground="#aaaaaa">SND:</span> MUTE'
else
    pct=$(awk '{ printf "%.0f", $2 * 100 }' <<<"$vol")
    printf "<span foreground=\"#aaaaaa\">SND:</span> %3s%%" "$pct"
fi
