// Waters a plant when its soil is dry.
#include <Servo.h>

const int SENSOR = A0;
const int LED = 13;
const int DRY = 620;          // higher means drier

Servo valve;

void setup() {
  Serial.begin(9600);
  pinMode(LED, OUTPUT);
  valve.attach(9);
  valve.write(0);
}

void loop() {
  int soil = analogRead(SENSOR);
  Serial.print("Soil: ");
  Serial.println(soil);

  if (soil > DRY) {
    digitalWrite(LED, HIGH);
    valve.write(90);          // open
    delay(3000);
    valve.write(0);           // and closed again
    digitalWrite(LED, LOW);
  }
  delay(60000UL);
}
