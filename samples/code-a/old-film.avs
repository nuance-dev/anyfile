# Clean up a film transfer
LoadPlugin("mvtools2.dll")

function Stabilise(clip c, int "blur")
{
    blur = Default(blur, 10)
    est  = c.DePanEstimate(range=1)
    return c.DePanStabilize(data=est, cutoff=1.0 / blur, mirror=15)
}

src = AviSource("holiday-1972.avi").AssumeFPS(18)
src = src.Crop(8, 6, -8, -6).ConvertToYV12()

fixed = src.Stabilise(12).Levels(16, 1.1, 235, 16, 235)
Subtitle(fixed, "Summer 1972", first_frame=0, last_frame=72, align=5, size=36)
LanczosResize(1440, 1080)
