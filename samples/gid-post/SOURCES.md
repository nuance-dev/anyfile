Both files are original synthetic examples released under the repository's MIT license.
They follow the ASCII postprocess mesh and results sections of the
[GiD 17 Customization Manual](https://downloads.gidsimulation.com/GiD_Documentation/Docs/GiD17/GiD_17_Customization_Manual.pdf#page=107).

- `arch.post.msh` describes a semicircular arch of 24 linear hexahedra in two material bands. Its 78 node numbers increase by ten.
- `arch.post.res` assigns illustrative nodal displacements and temperatures to that mesh. The crown moves 0.4 mm downward and the ends stay fixed. The scalar field goes from 290 K at the inner edge to 300 K at the outer edge. These are example fields, not solver predictions.
