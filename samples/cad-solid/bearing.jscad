// A deep groove ball bearing, cut open to show the balls.
import { booleans, colors, extrusions, primitives, transforms } from '@jscad/modeling'

const { subtract, union } = booleans
const { colorize, colorNameToRgb } = colors
const { extrudeRotate } = extrusions
const { circle, cuboid, cylinderElliptic, rectangle, sphere } = primitives
const { rotateZ, translate } = transforms

export const getParameterDefinitions = () => [
  { name: 'bore', type: 'float', initial: 20, caption: 'Bore' },
  { name: 'outer', type: 'float', initial: 47, caption: 'Outside diameter' },
  { name: 'width', type: 'float', initial: 14, caption: 'Width' },
  { name: 'balls', type: 'int', initial: 9, caption: 'Balls' },
  { name: 'open', type: 'checkbox', checked: true, caption: 'Cut open' }
]

const ring = (from, to, width, pitch, ball) => {
  const band = rectangle({ size: [to - from, width], center: [(from + to) / 2, 0] })
  const groove = circle({ radius: ball * 1.03, center: [pitch, 0], segments: 64 })
  return extrudeRotate({ segments: 96 }, subtract(band, groove))
}

export const main = ({ bore, outer, width, balls, open }) => {
  const inside = bore / 2
  const outside = outer / 2
  const pitch = (inside + outside) / 2
  const ball = (outside - inside) * 0.3
  const wall = (outside - inside) * 0.31
  const window = translate([outside * 0.75, -outside * 0.75, 0], cuboid({ size: [outside * 1.5, outside * 1.5, width * 2] }))
  const steel = [0.72, 0.75, 0.79]

  const cut = (part) => open ? subtract(part, window) : part
  const inner = cut(ring(inside, inside + wall, width, pitch, ball))
  const outerRing = cut(ring(outside - wall, outside, width, pitch, ball))
  const at = Array.from({ length: balls }, (_, i) => i * 2 * Math.PI / balls)
  const set = at.map((a) => rotateZ(a, translate([pitch, 0, 0], sphere({ radius: ball, segments: 40 }))))
  const band = extrudeRotate({ segments: 96 }, rectangle({ size: [1.2, ball * 0.9], center: [pitch, 0] }))
  const cage = subtract(band, ...at.map((a) => rotateZ(a, translate([pitch, 0, 0], sphere({ radius: ball * 1.06, segments: 24 })))))

  return [
    colorize(steel, inner),
    colorize(steel, outerRing),
    colorize([0.93, 0.94, 0.96], union(...set)),
    colorize(colorNameToRgb('goldenrod'), cage)
  ]
}
