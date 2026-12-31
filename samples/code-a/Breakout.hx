package;

import h2d.Graphics;
import hxd.Key;

enum BallState {
	Waiting;
	Flying(dx:Float, dy:Float);
}

class Breakout extends hxd.App {
	var paddle:Graphics;
	var ball:Graphics;
	var state:BallState = Waiting;

	static inline final SPEED = 300.0;

	override function init() {
		paddle = box(80, 12, 0x4FC3F7);
		paddle.y = s2d.height - 30;
		ball = box(10, 10, 0xFFFFFF);
	}

	function box(w:Float, h:Float, colour:Int):Graphics {
		final g = new Graphics(s2d);
		g.beginFill(colour);
		g.drawRect(0, 0, w, h);
		g.endFill();
		return g;
	}

	override function update(dt:Float) {
		paddle.x = s2d.mouseX - 40;
		switch state {
			case Waiting:
				ball.setPosition(paddle.x + 35, paddle.y - 12);
				if (Key.isPressed(Key.MOUSE_LEFT)) state = Flying(0.6, -0.8);
			case Flying(dx, dy):
				ball.x += dx * SPEED * dt;
				ball.y += dy * SPEED * dt;
				if (ball.x < 0 || ball.x > s2d.width) state = Flying(-dx, dy);
				if (ball.y < 0) state = Flying(dx, -dy);
				if (ball.y > s2d.height) state = Waiting;
		}
	}

	static function main() new Breakout();
}
