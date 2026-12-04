#!/usr/bin/env bash

cpu=$(top -bn1 | awk '/Cpu\(s\)/ {
    printf "%.0f", 100 - $8
}')

ram=$(free | awk '/^Mem:/ {
    printf "%.0f", ($3/$2)*100
}')

swp=$(free | awk '/^Swap:/ {
    if ($2 > 0) printf "%.0f", ($3/$2)*100
    else print 0
}')

dsk=$(df -BG / | awk 'NR==2 {
    gsub(/G/, "", $2)
    gsub(/G/, "", $3)
    printf "%.0f", ($3/$2)*100
}')

bat_dev=$(upower -e 2>/dev/null | grep '/battery_' | head -n1)
if [[ -n $bat_dev ]]; then
    bat=$(upower -i "$bat_dev" |
        awk '/percentage:/ {
            gsub(/%/, "", $2)
            printf "%.0f", $2
            exit
        }')
else
    bat="--"
fi

item() {
    local lbl=$1 val=$2 color='#aaaaaa' vtext
    if [[ $val == *[^0-9]* ]]; then
        vtext=$(printf '%3s' "$val")
    else
        vtext=$(printf '%3s%%' "$val")
        if [[ ${3:-} != plain ]]; then
            if (( val > 90 )); then
                color='#ed8796'
            elif (( val > 80 )); then
                color='#eed49f'
            fi
        fi
    fi
    printf '<span foreground="%s">%s: %s</span>' "$color" "$lbl" "$vtext"
}

SEP='    <span foreground="#aaaaaa" weight="bold">┃</span>    '

printf '%s%s%s%s%s%s%s%s%s' \
    "$(item CPU "$cpu")" "$SEP" "$(item RAM "$ram")" "$SEP" \
    "$(item SWP "$swp")" "$SEP" "$(item DSK "$dsk")" "$SEP" \
    "$(item BAT "$bat" plain)"
