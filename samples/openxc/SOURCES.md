# OpenXC vehicle traces

`short-drive.jsonl` is an original synthetic recording released under CC0-1.0.
The speed, engine speed, steering angle, brake and gear readings describe an
imaginary start, turn and stop. No trip, driver, vehicle or location data was used.

The record layout, Unix timestamps and units follow the
[OpenXC trace format and official signals](https://github.com/openxc/openxc-message-format#trace-file-format).
The file uses one JSON object per line and an optional metadata record.
