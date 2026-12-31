package {
    import flash.display.Sprite;
    import flash.events.Event;

    public class BouncingBall extends Sprite {
        private var ball:Sprite = new Sprite();
        private var speedY:Number = 0;
        private const GRAVITY:Number = 0.8;

        public function BouncingBall() {
            ball.graphics.beginFill(0xFF6600);
            ball.graphics.drawCircle(0, 0, 20);
            ball.graphics.endFill();
            ball.x = stage.stageWidth / 2;
            addChild(ball);
            addEventListener(Event.ENTER_FRAME, fall);
        }

        private function fall(event:Event):void {
            speedY += GRAVITY;
            ball.y += speedY;
            if (ball.y > stage.stageHeight - 20) {
                ball.y = stage.stageHeight - 20;
                speedY *= -0.9;
            }
        }
    }
}
