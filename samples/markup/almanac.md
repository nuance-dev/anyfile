---
title: The Lighthouse Keeper's Almanac
author: Point Farewell Light
date: 2024-03-01
---

![The light at dusk](x-lens.svg)

A **lamp** is only as good as its *lens*. The first lens of this kind was lit in 1823,[^1] and a good one still throws a small flame twenty miles out to sea.

> [!TIP]
> Clean the glass at noon, when it is warm. Cold brass sweats.

## The day's work

- [x] Wind the clock
- [x] Trim the wick
- [ ] Write the log before midnight
- [ ] Look at the sky, then look again

## Which lens for which water

| Order | Focal length | Burns per night | Use |
|:------|-----:|-----:|:----|
| First | 920 mm | 760 g | Great sea lights |
| Fourth | 250 mm | 160 g | Harbours |
| Sixth | 150 mm | 60 g | Piers |

## How far it carries

The range in nautical miles depends on two heights, the lamp $H$ and the eye $h$, both in metres:

$$d = 2.08\,\left(\sqrt{h} + \sqrt{H}\right)$$

```python
def range_nm(eye, lamp):
    """How far away a light can be seen, in nautical miles."""
    return 2.08 * (eye ** 0.5 + lamp ** 0.5)

print(round(range_nm(3, 42), 1))   # 17.1
```

## When the fog comes in

```mermaid
flowchart LR
  A[Fog bank] --> B{Island in sight?}
  B -- yes --> C[Light only]
  B -- no --> D[Start the horn]
  D --> E[Two blasts a minute]
```

[^1]: At Cordouan, at the mouth of the Gironde.
