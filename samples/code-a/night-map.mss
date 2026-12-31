@water: #10243a;
@land: #0b1420;
@road: #e8b04a;

Map { background-color: @land; }

#water { polygon-fill: @water; }

#roads[zoom >= 6] {
  line-color: @road;
  line-width: 0.5;
  line-opacity: 0.7;
  [class = 'motorway'] {
    line-width: 2;
    ::glow { line-color: lighten(@road, 20%); line-width: 6; line-opacity: 0.15; }
  }
}

#cities[population > 100000] {
  text-name: "[name]";
  text-face-name: "DejaVu Sans Book";
  text-fill: #fff;
  text-halo-fill: fadeout(@land, 30%);
  text-halo-radius: 2;
}
