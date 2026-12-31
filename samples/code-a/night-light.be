# Tasmota: a night light that follows the hour
class NightLight
  var level

  def init()
    self.level = 0
    tasmota.add_cron("0 0 * * * *", / -> self.update(), "night_light")
  end

  def update()
    var hour = tasmota.rtc()['local'] / 3600 % 24
    if hour >= 22 || hour < 6
      self.level = 40
    elif hour >= 19
      self.level = 160
    else
      self.level = 0
    end
    light.set({'power': self.level > 0, 'bri': self.level})
    print(string.format("Light at %i", self.level))
  end
end

night_light = NightLight()
