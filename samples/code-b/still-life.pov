// Three spheres on a chequered table
#version 3.7;
global_settings { assumed_gamma 1.0 }
#include "colors.inc"
#include "textures.inc"

camera {
  location <0, 2.4, -7>
  look_at  <0, 0.8, 0>
  angle 38
}

light_source { <-6, 9, -6> color White * 1.2 area_light 2*x, 2*z, 5, 5 adaptive 1 jitter }
sky_sphere { pigment { gradient y color_map { [0 rgb <0.8, 0.88, 1>] [1 rgb <0.2, 0.4, 0.8>] } } }

plane { y, 0
  pigment { checker rgb 0.9, rgb 0.25 scale 0.6 }
  finish { reflection 0.12 }
}

#declare Hues = array[3] { <0.9, 0.15, 0.1>, <0.95, 0.75, 0.1>, <0.1, 0.35, 0.8> }
#for (I, 0, 2)
  sphere { <(I - 1) * 1.7, 0.75, mod(I, 2) * 0.8>, 0.75
    pigment { rgb Hues[I] }
    finish { phong 0.8 phong_size 120 reflection { 0.05, 0.4 fresnel on } }
    interior { ior 1.5 }
  }
#end
