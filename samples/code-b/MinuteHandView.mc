using Toybox.Graphics;
using Toybox.Math;
using Toybox.System;
using Toybox.WatchUi;

// A watch face with a single hand
class MinuteHandView extends WatchUi.WatchFace {
    function initialize() {
        WatchFace.initialize();
    }

    function onUpdate(dc) {
        var clock = System.getClockTime();
        var cx = dc.getWidth() / 2;
        var cy = dc.getHeight() / 2;
        var angle = (clock.min / 60.0) * Math.PI * 2;

        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        dc.setPenWidth(4);
        dc.drawLine(cx, cy, cx + cx * 0.8 * Math.sin(angle), cy - cy * 0.8 * Math.cos(angle));
        dc.drawText(cx, cy + 30, Graphics.FONT_NUMBER_MILD, clock.hour.format("%02d"), Graphics.TEXT_JUSTIFY_CENTER);
    }
}
